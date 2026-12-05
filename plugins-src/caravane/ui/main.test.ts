// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { GameClient } from '@webgames/sdk/client';
import type { View } from '../src/rules.ts';
import type { Card, Contract } from '../src/core.ts';
import { mount } from './main.ts';
import { carte } from './art.ts';

type PV = Parameters<Parameters<GameClient<View>['onView']>[0]>[0];

const NAMES: Record<string, string> = { a: 'Anouk', b: '<img src=x>', c: 'Inès' };
const EXTRA: Record<string, string> = { d: 'Fantôme' }; // pseudo piège, hors de la partie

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
    nameOf: (id: string) => NAMES[id] ?? EXTRA[id] ?? id,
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

  const plis = (over: Partial<View> = {}, pv: Partial<PV> = {}) =>
    round({
      phase: 'plis', draft: null, trickNo: 2, totalTricks: 13,
      hand: [C('indigo', 9), C('safran', 2), C('indigo', 4), C('etoile', 3)],
      contracts: [K(C('safran', 1), 'a', '1'), K(C('the', 5), 'b', '2')],
      trick: { leader: 'b', plays: [{ seat: 'b', card: C('indigo', 6) }, { seat: 'c', card: C('sel', 3) }], winner: null },
      lanterns: { a: 'disponible', b: 'disponible', c: 'disponible' },
      ...over,
    }, pv);
  const handBtns = (root: HTMLElement) => [...root.querySelectorAll<HTMLButtonElement>('[data-main] button')];

  it('pli : seules les cartes jouables sont actives ; Jouer envoie jouer {card}', () => {
    const { root, client, show } = setup();
    show(plis());
    const hb = handBtns(root);
    expect(hb.map((b) => b.disabled)).toEqual([false, true, false, true]);
    expect(root.textContent).toContain('mène le pli');
    click(hb[1]!);
    click(root.querySelector('[data-jouer]')!);
    expect(client.act).not.toHaveBeenCalled();
    click(hb[2]!);
    click(root.querySelector('[data-jouer]')!);
    expect(client.act).toHaveBeenCalledWith('jouer', { card: { s: 'indigo', v: 4 } });
  });

  it('pli : l entame est libre et immédiate ; pas mon tour → main désactivée', () => {
    const { root, client, show } = setup();
    show(plis({ trick: { leader: 'a', plays: [], winner: null } }));
    expect(handBtns(root).every((b) => !b.disabled)).toBe(true);
    click(handBtns(root)[1]!);
    click(root.querySelector('[data-jouer]')!);
    expect(client.act).toHaveBeenCalledWith('jouer', { card: { s: 'safran', v: 2 } });
    show(plis({ trick: { leader: 'c', plays: [], winner: null } }));
    expect(handBtns(root).every((b) => b.disabled)).toBe(true);
    expect(root.querySelector('[data-attente]')!.textContent).toContain('Inès entame');
  });

  it('fantôme : le chef clique une carte visible et envoie jouer {card, pourFantome:true}', () => {
    const { root, client, show } = setup();
    show(plis({
      seats: ['a', 'b', 'fantome'], fantome: { piles: [{ top: C('indigo', 2), hidden: true }, { top: C('sel', 5), hidden: false }] },
      trick: { leader: 'b', plays: [{ seat: 'b', card: C('indigo', 6) }], winner: null },
    }));
    const fc = [...root.querySelectorAll<HTMLButtonElement>('[data-fantome] button')];
    expect(fc.map((b) => b.disabled)).toEqual([false, true]);
    expect(handBtns(root).every((b) => b.disabled)).toBe(true);
    click(fc[0]!);
    click(root.querySelector('[data-jouer]')!);
    expect(client.act).toHaveBeenCalledWith('jouer', { card: { s: 'indigo', v: 2 }, pourFantome: true });
    // un dos exactement sous chaque pile qui cache une carte
    const piles = [...root.querySelectorAll('[data-fantome] [data-pile]')];
    expect(piles.map((x) => x.querySelectorAll('[aria-label="Carte face cachée"]').length)).toEqual([1, 0]);
  });

  it('pli : règles de l étape, souffrant et porteur visibles (colonne et sièges)', () => {
    const { root, show } = setup();
    show(plis({ mission: 6, souffrant: 'b', contracts: [K(C('safran', 1), 'a'), K(C('the', 5), 'c')] }));
    const aside = root.querySelector('.cv-aside')!;
    expect(aside.textContent).toContain('Étape 6');
    expect(aside.textContent).toContain('Voyageur souffrant : désigné par le chef');
    expect(aside.textContent).toContain('Voyageur souffrant : <img src=x>');
    expect(root.querySelector('[data-siege="b"]')!.textContent).toContain('souffrant');
    expect(root.querySelector('[data-siege="b"]')!.textContent).not.toContain('aucun contrat');
    show(plis({ mission: 24, seats: ['a', 'b', 'fantome'], porteur: 'fantome', fantome: { piles: [] }, contracts: [K(C('safran', 1), 'a')] }));
    expect(root.querySelector('.cv-aside')!.textContent).toContain('Premier et dernier pli : Voyageur fantôme');
    expect(root.querySelector('[data-siege="fantome"]')!.textContent).toContain('premier et dernier pli');
    show(plis({ mission: 24, porteur: 'a', contracts: [K(C('safran', 1), 'b')] }));
    expect(root.querySelector('.cv-moi-pli')!.textContent).toContain('premier et dernier pli');
  });

  it('pli : silence des lanternes → « Lanterne : pas avant le pli N »', () => {
    const { root, show } = setup();
    show(plis({ mission: 8, trickNo: 1, trick: { leader: 'a', plays: [], winner: null } }));
    expect(root.querySelector('.cv-moi-pli')!.textContent).toContain('Lanterne : pas avant le pli 3');
    show(plis({ mission: 1, trickNo: 1 }));
    expect(root.querySelector('.cv-moi-pli')!.textContent).toContain('Lanterne : avant la première carte d’un pli');
  });

  it('say : « Fantôme » en milieu de phrase → « voyageur fantôme »', () => {
    const { root, fail, show } = setup();
    show(round());
    fail('@{b} a remporté Thé 5, promis à Fantôme.');
    expect(root.querySelector('[role="alert"]')!.textContent).toBe('<img src=x> a remporté Thé 5, promis à voyageur fantôme.');
    fail('Fantôme a remporté Thé 5, promis à @{a}.');
    expect(root.querySelector('[role="alert"]')!.textContent).toBe('Voyageur fantôme a remporté Thé 5, promis à Anouk.');
  });

  it('fin : le contrat rompu est celui indiqué par l issue (sceau ›› ne désigne pas ›)', () => {
    const { root, show } = setup();
    const contracts = [K(C('safran', 1), 'a', '›'), K(C('the', 5), 'b', '››')];
    show(plis({ phase: 'fin', trick: null, contracts, outcome: { status: 'fail', reason: 'Le sceau ›› est livré avant le sceau ›.', contract: 1 } }));
    expect(root.querySelector('[aria-label*="Thé 5"][aria-label*="perdu"]')).not.toBeNull();
    expect(root.querySelector('[aria-label*="Safran 1"][aria-label*="perdu"]')).toBeNull();
  });

  it('fin : Retenter et Étape suivante relancent l étape dès le retour sur la route ; Retour non', () => {
    const { root, client, show } = setup();
    const fin = (o: View['outcome']) => plis({ phase: 'fin', trick: null, mission: 5, outcome: o });
    show(fin({ status: 'fail', reason: 'Plis épuisés.' }));
    click(button(root, 'Retenter l’étape')!);
    expect(client.act).toHaveBeenLastCalledWith('continuer', {});
    show(view({ unlocked: [1, 2, 3, 4, 5], won: [1, 2, 3, 4] }));
    expect(client.act).toHaveBeenLastCalledWith('partir', { mission: 5 });
    show(fin({ status: 'win' }));
    click(button(root, 'Étape 6')!);
    show(view({ unlocked: [1, 2, 3, 4, 5, 6], won: [1, 2, 3, 4, 5] }));
    expect(client.act).toHaveBeenLastCalledWith('partir', { mission: 6 });
    client.act.mockClear();
    show(fin({ status: 'win' }));
    click(button(root, 'Retour à la route')!);
    show(view({ unlocked: [1, 2, 3, 4, 5, 6], won: [1, 2, 3, 4, 5] }));
    show(view({ unlocked: [1, 2, 3, 4, 5, 6], won: [1, 2, 3, 4, 5] }));
    expect(client.act.mock.calls).toEqual([['continuer', {}]]);
  });

  it('lanterne : les positions fausses sont désactivées ; vent de sable masque les positions', () => {
    const { root, client, show } = setup();
    const lead = { trick: { leader: 'a', plays: [], winner: null }, hand: [C('safran', 4), C('safran', 8), C('indigo', 7), C('etoile', 3)] };
    show(plis({ ...lead, canLantern: false }));
    expect(button(root, 'Lever la lanterne')).toBeUndefined();
    show(plis({ ...lead, canLantern: true }));
    click(button(root, 'Lever la lanterne')!);
    const cards = [...root.querySelectorAll<HTMLButtonElement>('[data-lant]')];
    expect(cards[3]!.disabled).toBe(true);
    click(cards[1]!);
    const radios = [...root.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    expect(radios.map((b) => b.disabled)).toEqual([false, true, true]);
    click(radios[0]!);
    click(root.querySelector('[data-lever]')!);
    expect(client.act).toHaveBeenCalledWith('lanterne', { card: { s: 'safran', v: 8 }, pos: 'haut' });
    show(plis({ ...lead, mission: 15, canLantern: true }));
    click(button(root, 'Lever la lanterne')!);
    expect(root.querySelector('[role="radio"]')).toBeNull();
    expect(root.textContent).toContain('Vent de sable : la lanterne est voilée');
    click(root.querySelectorAll('[data-lant]')[2]!);
    click(root.querySelector('[data-lever]')!);
    expect(client.act).toHaveBeenLastCalledWith('lanterne', { card: { s: 'indigo', v: 7 }, pos: null });
  });

  it('fin : échec affiche la raison et Retenter envoie continuer', () => {
    const { root, client, show } = setup();
    show(plis({ phase: 'fin', trick: null, trickNo: 5, outcome: { status: 'fail', reason: '@{b} a remporté Thé 5, promis à @{a}.', contract: 1 } }));
    expect(root.textContent).toContain('<img src=x> a remporté Thé 5, promis à Anouk.');
    expect(root.querySelector('img')).toBeNull();
    expect(root.querySelector('[aria-label*="Thé 5"][aria-label*="perdu"]')).not.toBeNull();
    expect(root.textContent).toContain('0 sur 2');
    click(button(root, 'Retenter l’étape')!);
    expect(client.act).toHaveBeenCalledWith('continuer', {});
    show(view({ unlocked: [1, 2, 3], won: [1, 2] }));
    expect(root.querySelector('.cv-detail h2')!.textContent).toBe('Étape 3');
  });

  it('fin : réussite, contrats livrés avec qui et quel pli ; Étape suivante', () => {
    const { root, client, show } = setup();
    show(plis({ phase: 'fin', trick: null, outcome: { status: 'win' }, contracts: [{ ...K(C('safran', 1), 'a', '1'), doneAt: 0 }, { ...K(C('the', 5), 'b', '2'), doneAt: 3 }] }));
    expect(root.textContent).toContain('Contrats honorés');
    expect(root.textContent).toContain('<img src=x> · pli 4');
    click(button(root, 'Étape 4')!);
    expect(client.act).toHaveBeenCalledWith('continuer', {});
  });

  it('journal en aria-live ; un pseudo « Fantôme » n est pas renommé', () => {
    const { root, show } = setup();
    show(plis({ log: ['Pli 1 · @{d} remporte le pli.', 'Pli 2 · Fantôme remporte le pli et livre Thé 5.'] }));
    const j = root.querySelector('[data-journal]')!;
    expect(j.getAttribute('aria-live')).toBe('polite');
    expect(j.textContent).toContain('Pli 1 · Fantôme remporte le pli.');
    expect(j.textContent).toContain('Pli 2 · Voyageur fantôme remporte le pli et livre Thé 5.');
  });

  it('revoir le dernier pli', () => {
    const { root, show } = setup();
    show(plis({ lastTrick: { leader: 'c', plays: [{ seat: 'c', card: C('sel', 2) }, { seat: 'a', card: C('sel', 7) }, { seat: 'b', card: C('the', 1) }], winner: 'a' } }));
    click(button(root, 'Revoir le dernier pli')!);
    const d = root.querySelector('[data-dernier]')!;
    expect(d.querySelectorAll('[aria-label="Sel 7"]')).toHaveLength(1);
    expect(d.textContent).toContain('Anouk');
  });

  it('lanterne : une fois sa carte jouée, la lanterne est « utilisée », sans position', () => {
    const { root, show } = setup();
    show(plis({ lanterns: { a: 'disponible', b: { card: C('the', 8), pos: 'haut', played: false }, c: 'disponible' } }));
    expect(root.querySelector('[data-siege="b"]')!.textContent).toContain('sa plus forte');
    show(plis({ lanterns: { a: 'disponible', b: { card: C('the', 8), pos: 'haut', played: true }, c: 'disponible' } }));
    const b = root.querySelector('[data-siege="b"]')!;
    expect(b.querySelector('[aria-label="Lanterne utilisée"]')).not.toBeNull();
    expect(b.textContent).not.toContain('sa plus forte');
    expect(b.textContent).toContain('Lanterne utilisée · Thé 8');
    expect(b.textContent).toContain('lanterne utilisée');
  });
});
