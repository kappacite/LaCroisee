// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { GameClient } from '@webgames/sdk/client';
import type { View } from '../src/rules.ts';
import { SCENARIOS } from '../src/scenarios.ts';
import { mount } from './main.ts';

type PV = Parameters<Parameters<GameClient<View>['onView']>[0]>[0];

const NAMES: Record<string, string> = { '0': 'Alex', '1': '<img src=x>', '2': 'Lou' };

function view(over: Partial<View> = {}, pv: Partial<PV> = {}): PV {
  return {
    view: {
      phase: 'choix', won: [], unlocked: ['1-1'], budget: 4, last: null, lastWin: false,
      scenario: null, constraints: [], board: [], hand: [], handCounts: {}, turn: null,
      hintsLeft: 0, placed: 0, shown: {}, revealed: 0, evaluation: null,
      ...over,
    },
    me: '0', active: ['0', '1', '2'], seq: 1,
    ...pv,
  } as PV;
}

function setup() {
  let cb: ((v: PV, me: string) => void) | undefined;
  let err: ((e: { message: string }) => void) | undefined;
  const client = {
    me: '0',
    players: Object.entries(NAMES).map(([id, name]) => ({ id, name })),
    nameOf: (id: string) => NAMES[id] ?? id,
    onView: (f: (v: PV, me: string) => void) => ((cb = f), () => true),
    onError: (f: (e: { message: string }) => void) => ((err = f), () => true),
    act: vi.fn(),
  } as unknown as GameClient<View> & { act: ReturnType<typeof vi.fn> };
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  mount(root, client);
  return { root, client, show: (v: PV) => cb!(v, '0'), fail: (m: string) => err!({ message: m }) };
}

const empty = (n = 6) => Array.from({ length: n }, () => [] as View['board'][number]);
const poseView = (over: Partial<View> = {}, pv: Partial<PV> = {}) =>
  view({
    phase: 'pose', scenario: '1-1', constraints: [[{ k: 'count', n: 2 }], [], [], [], [], []], board: empty(),
    hand: [{ v: 3, c: 'noir' }, { v: 8, c: 'blanc' }], handCounts: { '0': 2, '1': 2, '2': 2 }, turn: '0', hintsLeft: 4,
    ...over,
  }, pv);

describe('ui cordée', () => {
  it('choix : seul le scénario 1-1 est cliquable et envoie choisir', () => {
    const { root, client, show } = setup();
    show(view());
    const btns = [...root.querySelectorAll<HTMLButtonElement>('[data-sc]')];
    expect(btns).toHaveLength(SCENARIOS.length);
    const live = btns.filter((b) => b.getAttribute('aria-disabled') !== 'true');
    expect(live).toHaveLength(1);
    expect(live[0]!.getAttribute('aria-label')).toBe('Montagne 1, niveau 1 : Les Contreforts');
    live[0]!.click();
    expect(client.act).toHaveBeenCalledWith('choisir', { scenario: '1-1' });
    btns[1]!.click();
    expect(client.act).toHaveBeenCalledTimes(1);
  });

  it('choix : réessayer avec budget, badge gagné, terminer en deux clics', () => {
    const { root, client, show } = setup();
    show(view({ won: ['1-1'], unlocked: ['1-1', '1-2'], last: '1-2', lastWin: false, budget: 5 }));
    expect(root.textContent).toContain('Réessayer : 5 indices');
    expect(root.querySelector('[data-sc="1-1"]')!.textContent).toContain('gagné');
    const end = [...root.querySelectorAll('button')].find((b) => b.textContent === 'Terminer la campagne')!;
    end.click();
    expect(client.act).not.toHaveBeenCalled();
    expect(end.textContent).toBe('Confirmer');
    end.click();
    expect(client.act).toHaveBeenCalledWith('terminer', {});
  });

  it('pose : carte puis palier envoie poser {card, palier, faceUp:false}', () => {
    const { root, client, show } = setup();
    show(poseView());
    expect(root.querySelector('[role="status"]')!.textContent).toBe('À toi de jouer');
    root.querySelectorAll<HTMLButtonElement>('[data-hand] button')[1]!.click();
    root.querySelector<HTMLButtonElement>('[data-palier="2"] button')!.click();
    expect(client.act).toHaveBeenCalledWith('poser', { card: 1, palier: 2, faceUp: false });
  });

  it('pose : case face visible envoie faceUp:true', () => {
    const { root, client, show } = setup();
    show(poseView());
    expect(root.textContent).toContain('face visible (indice) — 4 restants');
    root.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
    root.querySelectorAll<HTMLButtonElement>('[data-hand] button')[0]!.click();
    root.querySelector<HTMLButtonElement>('[data-palier="0"] button')!.click();
    expect(client.act).toHaveBeenCalledWith('poser', { card: 0, palier: 0, faceUp: true });
  });

  it('pose : paliers P6 en haut, P1 en bas ; annonce du tour', () => {
    const { root, show } = setup();
    show(poseView({ turn: '1' }));
    const ids = [...root.querySelectorAll<HTMLElement>('[data-palier]')].map((e) => e.dataset.palier);
    expect(ids).toEqual(['5', '4', '3', '2', '1', '0']);
    expect(root.querySelector('[role="status"]')!.textContent).toBe('À <img src=x> de jouer');
    expect(root.querySelector('img')).toBeNull();
    show(poseView({ turn: null }));
    expect(root.querySelector('[role="status"]')!.textContent).toBe('Premier joueur libre');
  });

  it('carte face cachée affiche le rang et le pseudo, jamais de valeur', () => {
    const { root, show } = setup();
    const board = empty();
    board[0] = [{ player: '2', rank: 3, card: null, faceUp: false }, { player: '0', rank: 1, card: { v: 7, c: 'noir' }, faceUp: false }, { player: '2', rank: 2, card: { v: 9, c: 'blanc' }, faceUp: false }];
    show(poseView({ board }));
    const p0 = root.querySelector('[data-palier="0"]')!.textContent!;
    expect(p0).toContain('?');
    expect(p0).toContain('Lou');
    expect(p0).toContain('7●');
    expect(p0).toContain('(cachée)');
    expect(p0).toContain('9○');
  });

  it('cartes ouvertes : rang et pseudo ; « (cachée) » seulement pour ma carte face cachée', () => {
    const { root, show } = setup();
    const board = empty();
    board[0] = [{ player: '2', rank: 1, card: { v: 5, c: 'noir' }, faceUp: true }];
    board[1] = [{ player: '0', rank: 2, card: { v: 6, c: 'blanc' }, faceUp: true }];
    board[2] = [{ player: '0', rank: 3, card: { v: 7, c: 'noir' }, faceUp: false }];
    show(poseView({ board }));
    const t = (p: number) => root.querySelector(`[data-palier="${p}"] .cd-cards`)!.textContent!;
    expect(t(0)).toContain('#1 · Lou');
    expect(t(0)).not.toContain('(cachée)');
    expect(t(1)).toContain('#2 · Alex');
    expect(t(1)).not.toContain('(cachée)');
    expect(t(2)).toContain('(cachée)');
  });

  it('pose : les cartes montrées au bivouac restent visibles', () => {
    const { root, show } = setup();
    show(poseView({ shown: { '0': { v: 5, c: 'noir' }, '1': { v: 9, c: 'blanc' }, '2': { v: 1, c: 'noir' } } }));
    expect(root.querySelector('.cd-shown')!.textContent).toContain('<img src=x> : 9○');
    expect(root.querySelector('.cd-shown')!.textContent).toContain('Alex : 5●');
    show(poseView());
    expect(root.querySelector('.cd-shown')).toBeNull();
  });

  it('brouillard affiche « ? » et les contraintes passent par constraintLabel', () => {
    const { root, show } = setup();
    show(poseView({ constraints: [[{ k: 'count', n: 2 }], null, [], [], [], []] }));
    expect(root.querySelector('[data-palier="0"]')!.textContent).toContain('exactement 2 cartes');
    expect(root.querySelector('[data-palier="1"] .cd-constraints')!.textContent).toBe('?');
  });

  it('révélation : Suivant envoie suivant ; fin affiche les échecs et Continuer', () => {
    const { root, client, show } = setup();
    const board = empty();
    board[0] = [{ player: '2', rank: 1, card: null, faceUp: false }];
    show(poseView({ phase: 'revelation', board, revealed: 0 }));
    const next = [...root.querySelectorAll('button')].find((b) => b.textContent === 'Suivant')!;
    next.click();
    expect(client.act).toHaveBeenCalledWith('suivant', {});
    next.focus();
    show(poseView({ phase: 'revelation', board, revealed: 0 }));
    expect((document.activeElement as HTMLElement).textContent).toBe('Suivant');
    board[0] = [{ player: '2', rank: 1, card: { v: 4, c: 'noir' }, faceUp: false }];
    show(poseView({ phase: 'revelation', board, revealed: 1, evaluation: { win: false, failures: [{ palier: 0, label: 'P1 : palier vide' }] } }));
    expect(root.textContent).toContain('La cordée a chuté');
    expect(root.textContent).toContain('P1 : palier vide');
    [...root.querySelectorAll('button')].find((b) => b.textContent === 'Continuer')!.click();
    expect(client.act).toHaveBeenCalledWith('continuer', {});
    show(poseView({ phase: 'revelation', board, revealed: 1, evaluation: { win: true, failures: [] } }));
    expect(root.textContent).toContain('Sommet atteint !');
  });

  it('bivouac : montrer envoie la carte choisie', () => {
    const { root, client, show } = setup();
    show(poseView({ phase: 'bivouac', shown: { '0': null, '1': { v: 5, c: 'blanc' }, '2': null } }));
    expect(root.textContent).toContain('5○');
    root.querySelectorAll<HTMLButtonElement>('[data-hand] button')[1]!.click();
    expect(client.act).toHaveBeenCalledWith('montrer', { card: 1 });
  });

  it('les pseudos passent par textContent ; refus → toast role=alert', () => {
    const { root, show, fail } = setup();
    const board = empty();
    board[0] = [{ player: '1', rank: 1, card: null, faceUp: false }];
    show(poseView({ board }));
    expect(root.querySelector('img')).toBeNull();
    expect(root.querySelector('[data-palier="0"]')!.textContent).toContain('<img src=x>');
    fail('Non.');
    expect(root.querySelector('.wg-toast')!.getAttribute('role')).toBe('alert');
  });

  it('le focus reste sur la carte sélectionnée', () => {
    const { root, show } = setup();
    show(poseView());
    const b = root.querySelectorAll<HTMLButtonElement>('[data-hand] button')[1]!;
    b.focus();
    b.click();
    expect(document.activeElement).toBe(root.querySelectorAll('[data-hand] button')[1]);
    expect((document.activeElement as HTMLElement).getAttribute('aria-pressed')).toBe('true');
  });

  it('plus d’indice : la case décochée, jamais de faceUp', () => {
    const { root, client, show } = setup();
    show(poseView());
    root.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
    show(poseView({ hintsLeft: 0 }));
    const box = root.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(box.checked).toBe(false);
    expect(box.disabled).toBe(true);
    root.querySelectorAll<HTMLButtonElement>('[data-hand] button')[0]!.click();
    root.querySelector<HTMLButtonElement>('[data-palier="0"] button')!.click();
    expect(client.act).toHaveBeenCalledWith('poser', { card: 0, palier: 0, faceUp: false });
  });

  it('joueur inactif : contrôles nativement désactivés', () => {
    const { root, show } = setup();
    show(poseView({ turn: '1' }, { active: ['1'] }));
    const all = [...root.querySelectorAll<HTMLButtonElement | HTMLInputElement>('[data-hand] button, .cd-drop, input[type="checkbox"]')];
    expect(all.length).toBeGreaterThan(0);
    expect(all.every((e) => e.disabled)).toBe(true);
  });

  it('aria-label du scénario : gagné et réessayer', () => {
    const { root, show } = setup();
    show(view({ won: ['1-1'], unlocked: ['1-1', '1-2'], last: '1-2', lastWin: false, budget: 5 }));
    expect(root.querySelector('[data-sc="1-1"]')!.getAttribute('aria-label')).toContain('gagné');
    expect(root.querySelector('[data-sc="1-2"]')!.getAttribute('aria-label')).toContain('Réessayer : 5 indices');
  });

  it('révélation : flip seulement sur les cartes nouvellement ouvertes', () => {
    const { root, show } = setup();
    const board = empty();
    board[0] = [{ player: '2', rank: 1, card: { v: 4, c: 'noir' }, faceUp: false }, { player: '2', rank: 2, card: null, faceUp: false }];
    show(poseView({ phase: 'revelation', board, revealed: 1 }));
    expect(root.querySelectorAll('.cd-flip')).toHaveLength(0);
    board[0] = [{ player: '2', rank: 1, card: { v: 4, c: 'noir' }, faceUp: false }, { player: '2', rank: 2, card: { v: 6, c: 'blanc' }, faceUp: false }];
    show(poseView({ phase: 'revelation', board, revealed: 2 }));
    expect(root.querySelectorAll('.cd-flip')).toHaveLength(1);
  });
});
