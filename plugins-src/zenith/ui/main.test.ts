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

  const jouer = { step: 'jouer' as const, suns: 2, faces: ['soleil', 'soleil', 'nuage', 'nuage'] as View['faces'] };

  it('Bourrasque : seuls les ballons avec 2 cartes sont cliquables ; Jouer sur X envoie jouer {card, target}', () => {
    const { root, client, show } = setup();
    show(view({ ...jouer, hand: ['bourrasque'], cards: { a: 1, b: 1, c: 3 } }));
    click(root.querySelector('[data-carte="bourrasque"]')!);
    expect(root.textContent).toContain('Jouer Bourrasque ?');
    expect(root.querySelector('.zn-main')).toBeNull(); // main masquée tant que le panneau est ouvert
    expect(root.querySelector<HTMLButtonElement>('[data-ballon="b"]')!.disabled).toBe(true);
    expect(root.querySelector<HTMLButtonElement>('[data-ballon="b"]')!.textContent).toContain('Pas assez de cartes');
    click(root.querySelector('[data-ballon="b"]')!);
    expect(button(root, 'Jouer sur')).toBeUndefined();
    click(root.querySelector('[data-ballon="c"]')!);
    click(button(root, 'Jouer sur Inès')!);
    expect(client.act).toHaveBeenCalledWith('jouer', { card: 'bourrasque', target: 'c' });
  });

  it('changer de carte armée oublie la cible précédente', () => {
    const { root, client, show } = setup();
    show(view({ ...jouer, hand: ['troc', 'bourrasque'], cards: { a: 1, b: 0, c: 3 } }));
    click(root.querySelector('[data-carte="troc"]')!);
    click(root.querySelector('[data-ballon="b"]')!);
    expect(button(root, 'Jouer sur <img')).toBeDefined();
    click(button(root, 'Annuler')!); // la main est masquée tant qu'une carte est armée
    click(root.querySelector('[data-carte="bourrasque"]')!);
    expect((button(root, 'Jouer')!.textContent)).not.toContain('Jouer sur');
    expect((root.querySelector('[data-focus="jouer-cible"]') as HTMLButtonElement).disabled).toBe(true);
    expect(client.act).not.toHaveBeenCalled();
  });

  it('victime de Bourrasque : choisir une carte puis Garder envoie garder {cards:[k]}', () => {
    const { root, client, show } = setup();
    show(view({ hand: ['abordage', 'calme'], pending: { k: 'bourrasque', who: ['a'] } }));
    expect((button(root, 'Garder') as HTMLButtonElement).disabled).toBe(true);
    click(root.querySelector('[data-choix="1"]')!);
    click(button(root, 'Garder')!);
    expect(client.act).toHaveBeenCalledWith('garder', { cards: ['calme'] });
  });

  it('victime de Bourrasque : la rangée de main est absente, Garder est accessible', () => {
    const { root, show } = setup();
    show(view({ hand: ['abordage', 'calme'], pending: { k: 'bourrasque', who: ['a'] } }));
    expect(root.querySelector('.zn-main')).toBeNull();
    expect(button(root, 'Garder')).toBeTruthy();
  });

  it('Tempête : garder exactement 2 cartes', () => {
    const { root, client, show } = setup();
    show(view({ hand: ['abordage', 'calme', 'vent'], pending: { k: 'tempete', who: ['a', 'b'] } }));
    click(root.querySelector('[data-choix="0"]')!);
    expect((button(root, 'Garder') as HTMLButtonElement).disabled).toBe(true);
    click(root.querySelector('[data-choix="2"]')!);
    click(button(root, 'Garder')!);
    expect(client.act).toHaveBeenCalledWith('garder', { cards: ['abordage', 'vent'] });
  });

  it('Tourbillon : choisir gauche envoie jouer {card, dir:"gauche"}', () => {
    const { root, client, show } = setup();
    show(view({ ...jouer, hand: ['tourbillon'] }));
    click(root.querySelector('[data-carte="tourbillon"]')!);
    click(button(root, 'gauche')!);
    expect(client.act).toHaveBeenCalledWith('jouer', { card: 'tourbillon', dir: 'gauche' });
  });

  it('bandeau d’attente avec le pseudo, victoire avec le pseudo du gagnant', () => {
    const { root, show } = setup();
    show(view({ turn: 'c', pending: { k: 'bourrasque', who: ['c'] } }));
    expect(root.querySelector('.zn-attente')!.textContent).toBe('Inès choisit…');
    show(view({ winner: 'b' }));
    expect(root.querySelector('.zn-victoire')!.textContent).toBe('<img src=x> atteint le zénith !');
    expect(root.querySelector('img')).toBeNull();
  });

  it('pioche à l’aveugle : adversaire puis dos de carte envoie aveugle {from, index}', () => {
    const { root, client, show } = setup();
    show(view({ cards: { a: 1, b: 0, c: 2 }, pending: { k: 'aveugle', who: ['a'] } }));
    expect(root.querySelector<HTMLButtonElement>('[data-ballon="b"]')!.disabled).toBe(true);
    click(root.querySelector('[data-ballon="c"]')!);
    click(root.querySelector('[data-dos="1"]')!);
    expect(client.act).toHaveBeenCalledWith('aveugle', { from: 'c', index: 1 });
  });

  it('carnet de bord en aria-live', () => {
    const { root, show } = setup();
    show(view({ log: ['x'] }));
    expect(root.querySelector('.zn-lignes')!.getAttribute('aria-live')).toBe('polite');
  });
});
