// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { GameClient } from '@webgames/sdk/client';
import type { View } from '../src/rules.ts';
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

const click = (e: Element) => e.dispatchEvent(new MouseEvent('click', { bubbles: true }));
const button = (root: HTMLElement, text: string) => [...root.querySelectorAll('button')].find((b) => b.textContent?.includes(text));
const empty = (n = 6) => Array.from({ length: n }, () => [] as View['board'][number]);
const poseView = (over: Partial<View> = {}, pv: Partial<PV> = {}) =>
  view({
    phase: 'pose', scenario: '1-1', constraints: [[{ k: 'count', n: 2 }], [], [], [], [], []], board: empty(),
    hand: [{ v: 3, c: 'noir' }, { v: 8, c: 'blanc' }], handCounts: { '0': 2, '1': 2, '2': 2 }, turn: '0', hintsLeft: 4,
    ...over,
  }, pv);
const hand = (root: HTMLElement) => [...root.querySelectorAll<HTMLButtonElement>('[data-hand] button')];
const sector = (root: HTMLElement, p: number) => root.querySelector(`.cd-hit[data-palier="${p}"]`)!;

describe('ui cordée', () => {
  it('campagne : seul le niveau 1-1 est jouable et envoie choisir', () => {
    const { root, client, show } = setup();
    show(view());
    expect(root.querySelectorAll('[data-mountain]')).toHaveLength(12);
    const levels = [...root.querySelectorAll<HTMLButtonElement>('[data-sc]')];
    expect(levels).toHaveLength(4);
    expect(levels[0]!.getAttribute('aria-label')).toBe('Montagne 1, niveau 1 : Les Contreforts');
    click(levels[1]!);
    expect(client.act).not.toHaveBeenCalled();
    click(levels[0]!);
    expect(client.act).toHaveBeenCalledWith('choisir', { scenario: '1-1' });
    click(button(root, 'Gravir le niveau 1')!);
    expect(client.act).toHaveBeenCalledTimes(2);
  });

  it('campagne : réessayer avec le budget, gagné, choix d’une autre montagne, terminer en deux clics', () => {
    const { root, client, show } = setup();
    show(view({ won: ['1-1'], unlocked: ['1-1', '1-2'], last: '1-2', lastWin: false, budget: 5 }));
    expect(root.querySelector('[data-sc="1-1"]')!.getAttribute('aria-label')).toContain('gagné');
    expect(root.querySelector('[data-sc="1-2"]')!.getAttribute('aria-label')).toContain('Réessayer (5 indices)');
    click(button(root, 'Réessayer (5 indices)')!);
    expect(client.act).toHaveBeenLastCalledWith('choisir', { scenario: '1-2' });
    click(root.querySelector('[data-mountain="3"]')!);
    expect(root.querySelector('.cd-camp-h2')!.textContent).toBe('Les Jumelles');
    expect(root.textContent).toContain('Gagne le niveau 4 de Le Col des Sommes');
    const end = root.querySelector<HTMLButtonElement>('[data-end]')!;
    click(end);
    expect(client.act).toHaveBeenCalledTimes(1);
    click(end);
    expect(client.act).toHaveBeenLastCalledWith('terminer', {});
  });

  it('pose : carte, palier, puis Poser envoie poser {card, palier, faceUp:false}', () => {
    const { root, client, show } = setup();
    show(poseView());
    expect(root.querySelector('[role="status"]')!.textContent).toBe("C'est ton tour, Alex. Ensuite : <img src=x>.");
    click(hand(root)[1]!);
    click(sector(root, 2));
    expect(root.querySelector('[data-poser]')!.textContent).toBe('Poser sur P3');
    click(root.querySelector('[data-poser]')!);
    expect(client.act).toHaveBeenCalledWith('poser', { card: 1, palier: 2, faceUp: false });
  });

  it('pose : sans carte, Poser affiche une erreur au lieu d’envoyer', () => {
    const { root, client, show } = setup();
    show(poseView());
    click(sector(root, 0));
    click(root.querySelector('[data-poser]')!);
    expect(client.act).not.toHaveBeenCalled();
    expect(root.querySelector('[role="alert"]')!.textContent).toContain('Choisis d');
  });

  it('pose : interrupteur face visible envoie faceUp:true ; clavier 1–6 et Entrée', () => {
    const { root, client, show } = setup();
    show(poseView());
    expect(root.textContent).toContain('Coûte 1 indice · il en reste 4');
    click(root.querySelector('[data-toggle]')!);
    expect(root.querySelector('[data-toggle]')!.getAttribute('aria-pressed')).toBe('true');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: '1' }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(client.act).toHaveBeenCalledWith('poser', { card: 0, palier: 0, faceUp: true });
  });

  it('pose : tour d’un autre joueur, premier joueur libre', () => {
    const { root, show } = setup();
    show(poseView({ turn: '1' }, { active: ['1'] }));
    expect(root.querySelector('[role="status"]')!.textContent).toBe('<img src=x> pose. Ensuite : Lou.');
    expect(root.querySelector('img')).toBeNull();
    show(poseView({ turn: null }));
    expect(root.querySelector('[role="status"]')!.textContent).toContain('Premier joueur libre');
  });

  it('face cachée : dos sans numéro, rang et poseur dans le libellé, jamais la valeur ; indices et rocher visibles', () => {
    const { root, show } = setup();
    const board = empty();
    board[0] = [{ player: '2', rank: 3, card: null, faceUp: false }, { player: '0', rank: 1, card: { v: 7, c: 'noir' }, faceUp: true }, { player: null, rank: 0, card: { v: 9, c: 'blanc' }, faceUp: true }];
    show(poseView({ board }));
    const g = root.querySelector('.cd-pt[data-palier="0"]')!;
    expect(g.querySelector('[data-key="0:3"]')!.textContent).not.toMatch(/\d/); // dos sans numéro ni valeur
    expect(g.querySelector('[data-key="0:3"]')!.getAttribute('aria-label')).toBe('Carte face cachée #3, posée par Lou');
    expect(g.querySelector('[data-key="0:1"]')!.getAttribute('aria-label')).toContain('7 noire, #1, posée par Alex, indice');
    expect(g.querySelector('[data-key="0:0"]')!.getAttribute('aria-label')).toBe('9 blanche, rocher');
  });

  it('pose : les cartes montrées au bivouac restent indiquées', () => {
    const { root, show } = setup();
    show(poseView({ shown: { '0': { v: 5, c: 'noir' }, '1': { v: 9, c: 'blanc' }, '2': { v: 1, c: 'noir' } } }));
    expect(root.querySelector('[data-player="1"]')!.textContent).toContain('a montré 9○');
  });

  it('brouillard : pastille « ? » ; contraintes en icônes avec libellé', () => {
    const { root, show } = setup();
    show(poseView({ constraints: [[{ k: 'sum', min: 14, max: 20 }], null, [], [], [], []] }));
    const c0 = root.querySelector('[data-chip="0"]')!;
    expect(c0.textContent).toContain('14–20');
    expect(c0.querySelector('[role="img"]')!.getAttribute('aria-label')).toBe('Somme entre 14 et 20');
    const c1 = root.querySelector('[data-chip="1"]')!;
    expect(c1.classList.contains('is-fog')).toBe(true);
    expect(c1.textContent).toContain('?');
  });

  it('révélation : Retourner envoie suivant ; Espace aussi', () => {
    const { root, client, show } = setup();
    const board = empty();
    board[0] = [{ player: '2', rank: 1, card: null, faceUp: false }];
    show(poseView({ phase: 'revelation', board, revealed: 0 }));
    click(root.querySelector('[data-suivant]')!);
    expect(client.act).toHaveBeenCalledWith('suivant', {});
    document.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }));
    expect(client.act).toHaveBeenCalledTimes(2);
  });

  it('défaite : échecs détaillés, réessayer = continuer puis choisir', () => {
    const { root, client, show } = setup();
    const board = empty();
    board[0] = [{ player: '2', rank: 1, card: { v: 9, c: 'noir' }, faceUp: false }];
    board[1] = [{ player: '0', rank: 2, card: { v: 4, c: 'blanc' }, faceUp: false }];
    show(poseView({ phase: 'revelation', board, revealed: 2, evaluation: { win: false, failures: [{ palier: 1, label: 'P1 et P2 : sommes non croissantes' }, { palier: 2, label: 'P3 : palier vide' }] } }));
    expect(root.textContent).toContain('La cordée a chuté');
    expect(root.querySelector('[data-failures]')!.textContent).toContain('P2 vaut 4, moins que les 9 de P1');
    click(button(root, 'Réessayer (5 indices)')!);
    expect(client.act.mock.calls).toEqual([['continuer', {}], ['choisir', { scenario: '1-1' }]]);
    click(button(root, 'Revoir le plateau')!);
    expect(button(root, 'Retour au verdict')).toBeTruthy();
  });

  it('victoire : sommet atteint, continuer vers le niveau suivant', () => {
    const { root, client, show } = setup();
    const board = empty();
    board[0] = [{ player: '2', rank: 1, card: { v: 4, c: 'noir' }, faceUp: false }];
    show(poseView({ phase: 'revelation', board, revealed: 1, evaluation: { win: true, failures: [] } }));
    expect(root.textContent).toContain('Sommet atteint !');
    click(button(root, 'Niveau 2 débloqué · Continuer')!);
    expect(client.act.mock.calls).toEqual([['continuer', {}], ['choisir', { scenario: '1-2' }]]);
  });

  it('bivouac : choisir puis montrer envoie la carte ; cartes des autres visibles', () => {
    const { root, client, show } = setup();
    show(poseView({ phase: 'bivouac', shown: { '0': null, '1': { v: 5, c: 'blanc' }, '2': null } }));
    expect(root.querySelector('[data-shown]')!.textContent).toContain('a montré 5○');
    click(hand(root)[1]!);
    click(button(root, 'Montrer le 8 ○ blanche')!);
    expect(client.act).toHaveBeenCalledWith('montrer', { card: 1 });
  });

  it('les pseudos passent par textContent ; refus → role=alert', () => {
    const { root, show, fail } = setup();
    const board = empty();
    board[0] = [{ player: '1', rank: 1, card: null, faceUp: false }];
    show(poseView({ board }));
    expect(root.querySelector('img')).toBeNull();
    expect(root.textContent).toContain('<img src=x>');
    fail('Non.');
    expect(root.querySelector('[role="alert"]')!.textContent).toBe('Non.');
  });

  it('le focus reste sur la carte sélectionnée', () => {
    const { root, show } = setup();
    show(poseView());
    const b = hand(root)[1]!;
    b.focus();
    b.click();
    expect(document.activeElement).toBe(hand(root)[1]);
    expect((document.activeElement as HTMLElement).getAttribute('aria-pressed')).toBe('true');
  });

  it('plus d’indice : interrupteur désactivé, jamais de faceUp', () => {
    const { root, client, show } = setup();
    show(poseView());
    click(root.querySelector('[data-toggle]')!);
    show(poseView({ hintsLeft: 0 }));
    expect(root.querySelector<HTMLButtonElement>('[data-toggle]')!.disabled).toBe(true);
    click(hand(root)[0]!);
    click(sector(root, 0));
    click(root.querySelector('[data-poser]')!);
    expect(client.act).toHaveBeenCalledWith('poser', { card: 0, palier: 0, faceUp: false });
  });

  it('joueur inactif : contrôles nativement désactivés, secteurs non cliquables', () => {
    const { root, show } = setup();
    show(poseView({ turn: '1' }, { active: ['1'] }));
    const all = [...root.querySelectorAll<HTMLButtonElement>('[data-hand] button, [data-poser], [data-toggle]')];
    expect(all.length).toBeGreaterThan(0);
    expect(all.every((e) => e.disabled)).toBe(true);
    expect(sector(root, 0).getAttribute('role')).toBeNull();
  });

  it('pose : seule la carte nouvellement posée est animée', () => {
    const { root, show } = setup();
    const board = empty();
    board[0] = [{ player: '2', rank: 1, card: null, faceUp: false }];
    show(poseView({ board }));
    expect(root.querySelectorAll('.cd-pose-in')).toHaveLength(0);
    board[1] = [{ player: '0', rank: 2, card: null, faceUp: false }];
    show(poseView({ board }));
    expect(root.querySelectorAll('.cd-pose-in')).toHaveLength(1);
  });

  it('pose : la carte posée apparaît en grand au centre puis vole jusqu’à son palier', () => {
    const anims: Array<{ onfinish: (() => void) | null }> = [];
    const proto = Element.prototype as unknown as { animate?: unknown };
    proto.animate = function () { const a = { onfinish: null }; anims.push(a); return a; };
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 1366, height: 768, right: 1366, bottom: 768, x: 0, y: 0, toJSON: () => ({}) });
    try {
      const { root, show } = setup();
      const board = empty();
      show(poseView({ board }));
      board[2] = [{ player: '1', rank: 1, card: null, faceUp: false }];
      show(poseView({ board }));
      expect(root.querySelector('.cd-vol')).not.toBeNull();
      expect(root.querySelector('.cd-vol-cap')!.textContent).toContain('P3');
      expect(root.querySelector('[data-key="2:1"]')!.classList.contains('is-volant')).toBe(true);
      show(poseView({ board })); // un rendu pendant le vol ne le coupe pas
      expect(root.querySelector('.cd-vol')).not.toBeNull();
      expect(root.querySelector('[data-key="2:1"]')!.classList.contains('is-volant')).toBe(true);
      anims.at(-1)!.onfinish!();
      expect(root.querySelector('.cd-vol')).toBeNull();
      expect(root.querySelector('[data-key="2:1"]')!.classList.contains('is-volant')).toBe(false);
    } finally {
      delete proto.animate;
      rect.mockRestore();
    }
  });
});
