// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { GameClient } from '@webgames/sdk/client';
import type { View } from '../src/rules.ts';
import { mount } from './main.ts';

type PV = Parameters<Parameters<GameClient<View>['onView']>[0]>[0];

const NAMES: Record<string, string> = { a: 'Malo', b: '<img src=x>', c: 'Inès' };
const card = (id: number, p: View['hand'][number]['p'], house = 0) => ({ id, p, house, owner: 'a', masked: false, favor: 0 });

function view(over: Partial<View> = {}, pv: Partial<PV> = {}): PV {
  return {
    view: {
      seats: ['a', 'b', 'c'], me: 'a', houses: { a: [0], b: [1], c: [2] }, hand: [card(1, 'duelliste'), card(2, 'garde')], deckCounts: {},
      cortege: [], placed: [], scores: { a: 1, b: 1, c: 1 }, out: [], handCounts: { a: 2, b: 2, c: 2 }, round: 1, phase: 'placement', first: 'a', placer: 'a',
      current: null, waiting: { who: 'a', k: 'placer' }, options: [], whereOptions: [{ k: 'centre' }], winners: null, log: [],
      ...over,
    },
    me: 'a', active: ['a'], seq: 1,
    ...pv,
  } as PV;
}

function setup() {
  let cb: ((v: PV, me: string) => void) | undefined;
  let err: ((e: { message: string }) => void) | undefined;
  const client = {
    me: 'a',
    players: Object.entries(NAMES).map(([id, name]) => ({ id, name })),
    nameOf: (id: string) => NAMES[id] ?? id,
    onView: (f: (v: PV, me: string) => void) => ((cb = f), () => true),
    onError: (f: (e: { message: string }) => void) => ((err = f), () => true),
    act: vi.fn(),
  } as unknown as GameClient<View> & { act: ReturnType<typeof vi.fn> };
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  mount(root, client);
  return { root, client, show: (v: PV) => cb!(v, 'a'), fail: (m: string) => err!({ message: m }) };
}

const click = (e: Element) => e.dispatchEvent(new MouseEvent('click', { bubbles: true }));
const button = (root: HTMLElement, text: string) => [...root.querySelectorAll('button')].find((b) => b.textContent?.includes(text));
const pile = (house: number, o: Partial<View['cortege'][number]> = {}): View['cortege'][number] =>
  ({ house, owner: 'b', masked: true, p: null, favor: 0, height: 1, resolved: false, ...o });

describe('ui masques', () => {
  it('à mon tour : choisir une carte puis « Poser ici » envoie poser {card, where:{k:"droite"}}', () => {
    const { root, client, show } = setup();
    show(view({ cortege: [pile(1)], whereOptions: [{ k: 'gauche' }, { k: 'droite' }] }));
    expect(button(root, 'Poser ici')).toBeUndefined(); // rien tant qu'aucune carte n'est choisie
    click(root.querySelector('[data-card="2"]')!);
    expect(root.querySelectorAll('[data-where]').length).toBe(2);
    click(root.querySelector('[data-where="droite"]')!);
    expect(client.act).toHaveBeenCalledWith('poser', { card: 2, where: { k: 'droite' } });
  });

  it('mes piles sont proposées dès la manche 2 seulement, et seulement pour la maison de la carte', () => {
    const { root, show } = setup();
    show(view({ cortege: [pile(1), pile(0, { owner: 'a', p: 'garde' })], whereOptions: [{ k: 'gauche' }, { k: 'droite' }] }));
    click(root.querySelector('[data-card="1"]')!);
    expect(root.querySelector('[data-where="pile-1"]')).toBeNull();
    show(view({ round: 2, cortege: [pile(1), pile(0, { owner: 'a', p: 'garde' }), pile(2)], whereOptions: [{ k: 'gauche' }, { k: 'droite' }, { k: 'pile', i: 1 }, { k: 'pile', i: 2 }] }));
    expect(root.querySelector('[data-where="pile-1"]')).not.toBeNull();
    expect(root.querySelector('[data-where="pile-2"]')).toBeNull(); // maison Rubis ≠ maison de ma carte
  });

  it('un invité masqué d un autre s affiche en dos, sans nom', () => {
    const { root, show } = setup();
    show(view({ cortege: [pile(1), pile(0, { owner: 'a', p: 'garde' }), pile(2, { masked: false, p: 'poison', owner: 'c' })] }));
    const piles = root.querySelectorAll('.mq-pile');
    expect(piles[0]!.querySelector('.mq-dos')).not.toBeNull();
    expect(piles[0]!.textContent).not.toMatch(/Duelliste|Garde|Poison|Comtesse/);
    expect(piles[0]!.getAttribute('aria-label')).toBe('Invité masqué, maison Saphir');
    expect(piles[1]!.getAttribute('aria-label')).toContain('Garde'); // le mien : je le connais
    expect(piles[2]!.querySelector('.mq-face')!.textContent).toContain('Poison');
  });

  it('pseudos par textContent ; maisons avec emblème et aria-label', () => {
    const { root, show } = setup();
    show(view({ log: ['@{b} pose un invité.'] }));
    expect(root.querySelector('img')).toBeNull();
    expect(root.textContent).toContain('<img src=x> pose un invité.');
    const m = root.querySelector('[aria-label="Maison Saphir"]')!;
    expect(m.querySelector('svg')).not.toBeNull();
    expect(root.querySelector('[role="log"]')!.getAttribute('aria-live')).toBe('polite');
  });

  it('à 2 joueurs, une maison déjà posée n est plus jouable', () => {
    const { root, show } = setup();
    const hand = [card(1, 'duelliste', 0), card(2, 'garde', 2)];
    const v = { seats: ['a', 'b'], houses: { a: [0, 2], b: [1, 3] }, scores: { a: 1, b: 1 }, handCounts: { a: 2, b: 2 }, hand, whereOptions: [{ k: 'gauche' }, { k: 'droite' }] } as Partial<View>;
    show(view({ ...v, cortege: [pile(1)] }));
    click(root.querySelector('[data-card="1"]')!);
    click(root.querySelector('[data-where="gauche"]')!);
    show(view({ ...v, placed: [0], hand: [hand[1]!, card(1, 'duelliste', 0)], cortege: [pile(0, { owner: 'a', p: 'duelliste' }), pile(1)] }));
    expect((root.querySelector('[data-card="2"]') as HTMLButtonElement).disabled).toBe(false);
    expect((root.querySelector('[data-card="1"]') as HTMLButtonElement).disabled).toBe(true);
  });

  it('résolution : lecture seule, halo sur la pile courante et ligne d attente', () => {
    const { root, show } = setup();
    show(view({ phase: 'resolution', placer: null, current: 1, waiting: { who: 'b', k: 'masque' }, whereOptions: [], cortege: [pile(1), pile(2), pile(0)] }, { active: ['b'] }));
    expect(root.querySelectorAll('.mq-pile--halo').length).toBe(1);
    expect(root.querySelectorAll('.mq-pile')[1]!.classList.contains('mq-pile--halo')).toBe(true);
    expect(root.querySelector('[data-where]')).toBeNull();
    expect(root.querySelector('.mq-attente')!.textContent).toContain('<img src=x>');
    expect((root.querySelector('[data-card="1"]') as HTMLButtonElement).disabled).toBe(true);
  });

  it('une erreur s affiche dans un toast role=alert', () => {
    const { root, show, fail } = setup();
    show(view());
    fail('Tu ne peux pas poser ici.');
    expect(root.querySelector('.wg-toast[role="alert"]')!.textContent).toBe('Tu ne peux pas poser ici.');
  });
});
