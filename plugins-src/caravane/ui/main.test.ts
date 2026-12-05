// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { GameClient } from '@webgames/sdk/client';
import type { View } from '../src/rules.ts';
import type { Card, Contract } from '../src/core.ts';
import { mount } from './main.ts';
import { carte } from './art.ts';

type PV = Parameters<Parameters<GameClient<View>['onView']>[0]>[0];

const NAMES: Record<string, string> = { a: 'Anouk', b: '<img src=x>', c: 'Inès' };

function view(over: Partial<View> = {}, pv: Partial<PV> = {}): PV {
  return {
    view: {
      phase: 'route', won: [], unlocked: [1], attempts: {}, mission: null, seats: [], chef: null, me: 'a',
      hand: [], handCounts: {}, fantome: null, contracts: [], souffrant: null, porteur: null, draft: null,
      trick: null, lastTrick: null, wins: {}, trickNo: 0, totalTricks: 0, lanterns: {}, distress: null,
      canLantern: false, canDistress: false, log: [], outcome: null,
      ...over,
    },
    me: 'a', active: ['a', 'b', 'c'], seq: 1,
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
const C = (s: Card['s'], v: number): Card => ({ s, v });
const K = (card: Card, owner: string | null = null, token: Contract['token'] = null): Contract => ({ card, token, owner, doneAt: null });
const round = (over: Partial<View> = {}, pv: Partial<PV> = {}) =>
  view({
    phase: 'repartition', mission: 3, seats: ['a', 'b', 'c'], chef: 'a', attempts: { 3: 1 },
    hand: [C('indigo', 9), C('safran', 2), C('etoile', 3)], handCounts: { a: 3, b: 3, c: 3 },
    contracts: [K(C('safran', 1), null, '1'), K(C('the', 5), null, '2')],
    draft: { turn: 'a', offer: null, answers: {} },
    ...over,
  }, pv);

describe('ui caravane', () => {
  it('route : seule l étape 1 est cliquable et Partir envoie partir {mission:1}', () => {
    const { root, client, show } = setup();
    show(view());
    const stages = [...root.querySelectorAll<HTMLButtonElement>('[data-etape]')];
    expect(stages).toHaveLength(50);
    click(stages[1]!);
    const go = root.querySelector<HTMLButtonElement>('[data-partir]')!;
    expect(go.disabled).toBe(true);
    expect(go.textContent).toBe('Franchis d’abord l’étape 1');
    click(go);
    expect(client.act).not.toHaveBeenCalled();
    click(stages[0]!);
    expect(root.querySelector('[data-partir]')!.textContent).toBe('Partir');
    click(root.querySelector('[data-partir]')!);
    expect(client.act).toHaveBeenCalledWith('partir', { mission: 1 });
  });

  it('route : étape gagnée à rejouer, feu interdit à l étape 50, terminer en deux clics', () => {
    const { root, client, show } = setup();
    const won = Array.from({ length: 49 }, (_, i) => i + 1);
    show(view({ won, unlocked: [...won, 50], attempts: { 1: 2 } }));
    expect(root.querySelector('.cv-detail h2')!.textContent).toBe('Étape 50');
    expect(root.querySelector('.cv-detail')!.textContent).toContain('Interdit');
    click(root.querySelector('[data-etape="1"]')!);
    expect(root.querySelector('[data-partir]')!.textContent).toBe('Rejouer cette étape');
    expect(root.querySelector('.cv-detail')!.textContent).toContain('Autorisé');
    const end = root.querySelector<HTMLButtonElement>('[data-terminer]')!;
    click(end);
    expect(client.act).not.toHaveBeenCalled();
    click(root.querySelector('[data-terminer]')!);
    expect(client.act).toHaveBeenCalledWith('terminer', {});
  });

  it('répartition : à mon tour, cliquer un contrat envoie prendre', () => {
    const { root, client, show } = setup();
    show(round());
    click(root.querySelector('[data-contrat="1"]')!);
    expect(client.act).toHaveBeenCalledWith('prendre', { contract: 1 });
  });

  it('répartition : pas mon tour, contrats désactivés et attente tirée de la vue', () => {
    const { root, client, show } = setup();
    show(round({ draft: { turn: 'b', offer: null, answers: {} } }, { active: ['b', 'c'] }));
    expect(root.querySelector<HTMLButtonElement>('[data-contrat="0"]')!.disabled).toBe(true);
    expect(root.querySelector('.cv-titre')!.textContent).toBe('Au tour de <img src=x>');
    click(root.querySelector('[data-contrat="0"]')!);
    expect(client.act).not.toHaveBeenCalled();
  });

  it('décision du chef : un non-chef voit Oui/Non et envoie repondre', () => {
    const { root, client, show } = setup();
    show(round({ mission: 12, chef: 'b', draft: { turn: null, offer: 0, answers: { a: null, c: true } } }));
    click(button(root, 'Oui, je peux')!);
    expect(client.act).toHaveBeenCalledWith('repondre', { oui: true });
    click(button(root, 'Non')!);
    expect(client.act).toHaveBeenLastCalledWith('repondre', { oui: false });
  });

  it('décision du chef : le chef attend les réponses avant de pouvoir attribuer', () => {
    const { root, client, show } = setup();
    show(round({ mission: 12, draft: { turn: null, offer: 0, answers: { b: null, c: true } } }));
    expect(root.textContent).toContain('En attente des réponses…');
    expect(button(root, 'Attribuer')).toBeUndefined();
    show(round({ mission: 12, draft: { turn: null, offer: 0, answers: { b: false, c: true } } }));
    click(button(root, 'Attribuer à Inès')!);
    expect(client.act).toHaveBeenCalledWith('attribuer', { contract: 0, seat: 'c' });
  });

  it('feu : céder une étoile est impossible (bouton désactivé)', () => {
    const { root, client, show } = setup();
    const trick = { leader: 'a', plays: [], winner: null };
    show(round({ phase: 'plis', draft: null, trick, trickNo: 1, totalTricks: 13, distress: { dir: 'gauche', accepted: ['a', 'b', 'c'], chosen: ['b'], done: false } }));
    expect(root.textContent).toContain('1 sur 3 ont choisi');
    const cards = [...root.querySelectorAll<HTMLButtonElement>('[data-ceder]')];
    expect(cards).toHaveLength(3);
    expect(cards[2]!.disabled).toBe(true);
    click(cards[2]!);
    expect(client.act).not.toHaveBeenCalled();
    click(cards[0]!);
    click(button(root, 'Céder Indigo 9')!);
    expect(client.act).toHaveBeenCalledWith('ceder', { card: { s: 'indigo', v: 9 } });
  });

  it('feu : proposer vers la gauche, puis accepter ou refuser', () => {
    const { root, client, show } = setup();
    const trick = { leader: 'a', plays: [], winner: null };
    show(round({ phase: 'plis', draft: null, trick, trickNo: 1, canDistress: true }));
    click(button(root, 'Vers la gauche')!);
    expect(client.act).toHaveBeenCalledWith('feu', { dir: 'gauche' });
    show(round({ phase: 'plis', draft: null, trick, trickNo: 1, distress: { dir: 'droite', accepted: ['b'], chosen: [], done: false } }, { active: ['a', 'c'] }));
    expect(root.textContent).toContain('1 sur 3');
    click(button(root, 'Accepter')!);
    expect(client.act).toHaveBeenLastCalledWith('accepter', {});
    click(button(root, 'Refuser')!);
    expect(client.act).toHaveBeenLastCalledWith('refuser', {});
  });

  it('les pseudos passent par textContent', () => {
    const { root, show, fail } = setup();
    show(round({ draft: { turn: 'b', offer: null, answers: {} } }));
    expect(root.querySelector('img')).toBeNull();
    expect(root.textContent).toContain('<img src=x>');
    fail('@{b} ne peut pas prendre de contrat.');
    expect(root.querySelector('[role="alert"]')!.textContent).toBe('<img src=x> ne peut pas prendre de contrat.');
    expect(root.querySelector('img')).toBeNull();
  });

  it('chaque carte a un aria-label « Indigo 9 » et un symbole, pas seulement une couleur', () => {
    const c = carte({ s: 'indigo', v: 9 }, 100);
    expect(c.getAttribute('aria-label')).toBe('Indigo 9');
    expect(c.querySelector('[data-symbole="indigo"]')).not.toBeNull();
    expect(c.textContent).toContain('INDIGO');
    expect(carte({ s: 'etoile', v: 4 }, 100).querySelector('[data-symbole="etoile"]')).not.toBeNull();
    expect(carte(null, 100).getAttribute('aria-label')).toBe('Carte face cachée');
    const { root, show } = setup();
    show(round());
    expect(root.querySelector('[aria-label="Indigo 9"]')).not.toBeNull();
  });
});
