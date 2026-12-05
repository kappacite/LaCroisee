// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { GameClient } from '@webgames/sdk/client';
import type { View } from '../src/rules.ts';
import { mount } from './main.ts';

type PV = Parameters<Parameters<GameClient<View>['onView']>[0]>[0];

const NAMES: Record<string, string> = { a: 'Malo', b: '<img src=x>', c: 'Inès' };

function view(over: Partial<View> = {}, pv: Partial<PV> = {}): PV {
  return {
    view: {
      seats: ['a', 'b', 'c'], me: 'a', hand: [], dice: { a: 4, b: 4, c: 4 }, cards: { a: 3, b: 3, c: 3 }, calme: { a: 0, b: 0, c: 0 },
      drawCount: 20, discardCount: 0, lastDiscard: null, dir: 1, turn: 'a', step: 'lancer', faces: [], toGive: 0, suns: 0, corde2: false,
      pending: null, winner: null, log: [],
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

describe('ui zenith', () => {
  it('à mon tour étape lancer, le bouton Lancer envoie lancer', () => {
    const { root, client, show } = setup();
    show(view());
    click(button(root, 'Lancer')!);
    expect(client.act).toHaveBeenCalledWith('lancer', {});
  });

  it('étape donner : cliquer un ballon adverse envoie donner {to}', () => {
    const { root, client, show } = setup();
    show(view({ step: 'donner', faces: ['soleil', 'corde', 'nuage', 'courrier'], toGive: 1, suns: 1 }));
    const cible = root.querySelector<HTMLButtonElement>('[data-ballon="c"]')!;
    expect(cible.disabled).toBe(false);
    click(cible);
    expect(client.act).toHaveBeenCalledWith('donner', { to: 'c' });
    expect(root.querySelector<HTMLButtonElement>('[data-ballon="a"]')).toBeNull(); // pas de don à soi-même
  });

  it('une carte trop chère est désactivée', () => {
    const { root, client, show } = setup();
    show(view({ step: 'jouer', faces: ['soleil', 'nuage', 'nuage', 'nuage'], suns: 1, hand: ['abordage', 'vent', 'grandLargage'] }));
    const cher = root.querySelector<HTMLButtonElement>('[data-carte="abordage"]')!;
    expect(cher.disabled).toBe(true);
    click(cher);
    expect(client.act).not.toHaveBeenCalled();
    click(root.querySelector('[data-carte="vent"]')!);
    expect(client.act).toHaveBeenCalledWith('jouer', { card: 'vent' });
  });

  it('les pseudos passent par textContent', () => {
    const { root, show } = setup();
    show(view({ log: ['@{b} lance : 1 Soleil.'] }));
    expect(root.querySelector('img')).toBeNull();
    expect(root.textContent).toContain('<img src=x> lance : 1 Soleil.');
    expect(root.textContent).not.toContain('@{b}');
  });

  it('chaque dé et chaque ballon a un aria-label (pas seulement une couleur)', () => {
    const { root, show } = setup();
    show(view({ step: 'jouer', faces: ['soleil', 'courrier', 'corde', 'nuage'] }));
    const des = [...root.querySelectorAll('.zn-de')];
    expect(des).toHaveLength(4);
    expect(des.map((d) => d.getAttribute('aria-label'))).toEqual(['Soleil', 'Courrier', 'Corde', 'Nuage']);
    const ballons = [...root.querySelectorAll('svg[role="img"]')];
    expect(ballons).toHaveLength(3);
    for (const b of ballons) expect(b.getAttribute('aria-label')).toMatch(/^Ballon \S+/);
  });

  it('les refus passent par un toast role=alert', () => {
    const { root, show, fail } = setup();
    show(view());
    fail('Ce n’est pas ton tour.');
    expect(root.querySelector('.wg-toast')!.getAttribute('role')).toBe('alert');
  });

  it('une main de 10 cartes se chevauche pour tenir avant le carnet de bord', () => {
    const { root, show } = setup();
    show(view({ step: 'jouer', suns: 3, hand: Array(10).fill('vent') }));
    const cartes = [...root.querySelectorAll<HTMLElement>('[data-carte]')];
    expect(cartes).toHaveLength(10);
    expect(cartes[0]!.style.marginLeft).toBe('');
    const pas = Math.floor(642 / 9);
    expect(cartes[1]!.style.marginLeft).toBe(`${pas - 142}px`);
    expect(128 + 9 * pas).toBeLessThanOrEqual(770);
    expect(cartes[0]!.getAttribute('aria-label')).toContain('Vent tournant');
  });

  it('Grappin sans adversaire muni de cartes se joue directement', () => {
    const { root, client, show } = setup();
    show(view({ step: 'jouer', suns: 1, hand: ['grappin'], cards: { a: 1, b: 0, c: 0 } }));
    click(root.querySelector('[data-carte="grappin"]')!);
    expect(client.act).toHaveBeenCalledWith('jouer', { card: 'grappin' });
  });
});
