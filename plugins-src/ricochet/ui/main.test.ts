// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameClient } from '@webgames/sdk/client';
import type { Card } from '../src/cards.js';
import type { View } from '../src/rules.js';
import { mount } from './main.js';

type PV = Parameters<Parameters<GameClient<View>['onView']>[0]>[0];

const NAMES: Record<string, string> = { '0': 'Alex', '1': 'Sacha', '2': 'Lou' };
const hand: Card[] = [
  { id: 1, color: 'rouge', value: '7' },
  { id: 2, color: 'bleu', value: '3' }, // unplayable on 5 rouge
  { id: 3, color: 'bleu', value: '5' },
  { id: 4, color: 'vert', value: '+2' },
  { id: 5, color: 'jaune', value: 'passe' },
  { id: 6, color: null, value: 'joker' },
  { id: 7, color: 'rouge', value: 'demi-tour' },
];

function view(over: Partial<View> = {}, pv: Partial<PV> = {}): PV {
  return {
    view: {
      hand,
      counts: { '0': 7, '1': 5, '2': 1 },
      top: { id: 50, color: 'rouge', value: '5' },
      color: 'rouge',
      direction: 1,
      drawCount: 40,
      phase: 'play',
      drawnId: null,
      ...over,
    },
    me: '0',
    active: ['0'],
    seq: 1,
    ...pv,
  };
}

function setup() {
  let cb: ((v: PV, me: string) => void) | undefined;
  const client = {
    me: '0',
    players: Object.entries(NAMES).map(([id, name]) => ({ id, name })),
    nameOf: vi.fn((id: string) => NAMES[id] ?? `Joueur ${Number(id) + 1}`),
    onView: (f: (v: PV, me: string) => void) => ((cb = f), () => true),
    onError: () => () => true,
    act: vi.fn(),
  } as unknown as GameClient<View> & { act: ReturnType<typeof vi.fn> };
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  mount(root, client);
  return { root, client, show: (v: PV) => cb!(v, '0') };
}

const handButtons = (root: HTMLElement) => [...root.querySelectorAll<HTMLButtonElement>('[data-hand] button')];
const byText = (root: HTMLElement, t: string) =>
  [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === t);

describe('ricochet ui', () => {
  beforeEach(() => document.body.replaceChildren());

  it('renders one button per card in hand, with French labels', () => {
    const { root, show } = setup();
    show(view());
    const btns = handButtons(root);
    expect(btns).toHaveLength(7);
    const labels = btns.map((b) => b.getAttribute('aria-label'));
    expect(labels).toContain('7 rouge');
    expect(labels).toContain('Joker');
    expect(labels).toContain('Plus deux vert');
  });

  it('marks unplayable cards aria-disabled and ignores clicks on them', () => {
    const { root, client, show } = setup();
    show(view());
    const blue3 = root.querySelector<HTMLButtonElement>('[data-id="2"]')!;
    expect(blue3.getAttribute('aria-disabled')).toBe('true');
    expect(root.querySelector('[data-id="3"]')!.getAttribute('aria-disabled')).toBe('false');
    blue3.click();
    expect(client.act).not.toHaveBeenCalled();
    root.querySelector<HTMLButtonElement>('[data-id="1"]')!.click();
    expect(client.act).toHaveBeenCalledWith('play', { card: 1 });
  });

  it('asks a colour for a joker, then plays it', () => {
    const { root, client, show } = setup();
    show(view());
    root.querySelector<HTMLButtonElement>('[data-id="6"]')!.click();
    expect(client.act).not.toHaveBeenCalled();
    expect(root.querySelector('dialog')!.hasAttribute('open')).toBe(true);
    byText(root, 'Bleu')!.click();
    expect(client.act).toHaveBeenCalledWith('play', { card: 6, color: 'bleu' });
    expect(root.querySelector('dialog')!.hasAttribute('open')).toBe(false);
  });

  it('shows « Passer » only in the drawn phase', () => {
    const { root, client, show } = setup();
    show(view());
    expect(byText(root, 'Passer')?.hidden ?? true).toBe(true);
    show(view({ phase: 'drawn', drawnId: 3 }));
    const pass = byText(root, 'Passer')!;
    expect(pass.hidden).toBe(false);
    expect(root.querySelector('[data-id="1"]')!.getAttribute('aria-disabled')).toBe('true');
    expect(root.querySelector('[data-id="3"]')!.getAttribute('aria-disabled')).toBe('false');
    pass.click();
    expect(client.act).toHaveBeenCalledWith('pass', {});
  });

  it('takes names from nameOf, for opponents, status and result', () => {
    const { root, client, show } = setup();
    show(view({}, { active: ['1'] }));
    expect(client.nameOf).toHaveBeenCalledWith('1');
    expect(root.textContent).toContain('Sacha');
    expect(root.textContent).toContain('Lou');
    expect(root.querySelector('[role="status"]')!.textContent).toBe('Au tour de Sacha');
    expect(handButtons(root).every((b) => b.getAttribute('aria-disabled') === 'true')).toBe(true);
    show(view({}, { active: [], result: { winners: ['1'], scores: { '0': 40, '1': 0, '2': 9 } } }));
    expect(root.querySelector('[role="status"]')!.textContent).toBe('Victoire de Sacha');
    expect(root.querySelector('table')!.textContent).toContain('Lou');
  });

  it('keeps focus on the same card across re-renders', () => {
    const { root, show } = setup();
    show(view());
    root.querySelector<HTMLButtonElement>('[data-id="3"]')!.focus();
    show(view({}, { seq: 2 }));
    expect((document.activeElement as HTMLElement).dataset.id).toBe('3');
  });

  it('draws from the pile on my turn', () => {
    const { root, client, show } = setup();
    show(view());
    root.querySelector<HTMLButtonElement>('[aria-label="Piocher"]')!.click();
    expect(client.act).toHaveBeenCalledWith('draw', {});
    expect(root.querySelector('[role="status"]')!.textContent).toBe('À toi de jouer');
  });
});
