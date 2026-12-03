// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameClient } from '@webgames/sdk/client';
import type { Kind, View } from '../src/rules.js';
import { mount } from './main.js';

type PV = Parameters<Parameters<GameClient<View>['onView']>[0]>[0];

const NAMES: Record<string, string> = { '0': 'Alex', '1': 'Sacha', '2': 'Lou', '3': 'Noa' };
const WORDS = Array.from({ length: 25 }, (_, i) => (i === 0 ? 'fleuve' : `mot${i}`));
const KEY: Kind[] = [
  ...Array<Kind>(9).fill('a'),
  ...Array<Kind>(8).fill('b'),
  ...Array<Kind>(7).fill('neutre'),
  'piege',
];

// teams: Ambre = Alex (captain) + Lou, Azur = Sacha (captain) + Noa
function view(me: string, over: Partial<View> = {}, pv: Partial<PV> = {}): PV {
  const myTeam = me === '0' || me === '2' ? 'a' : 'b';
  return {
    view: {
      words: WORDS,
      revealed: Array<Kind | null>(25).fill(null),
      key: me === '0' || me === '1' ? KEY : null,
      teams: { a: ['0', '2'], b: ['1', '3'] },
      captains: { a: '0', b: '1' },
      turn: 'a',
      phase: 'indice',
      clue: null,
      guessesLeft: 0,
      myTeam,
      remaining: { a: 9, b: 8 },
      log: [],
      ...over,
    },
    me,
    active: ['0'],
    seq: 1,
    ...pv,
  };
}

function setup(me: string) {
  let cb: ((v: PV, me: string) => void) | undefined;
  const client = {
    me,
    players: Object.entries(NAMES).map(([id, name]) => ({ id, name })),
    nameOf: vi.fn((id: string) => NAMES[id] ?? `Joueur ${Number(id) + 1}`),
    onView: (f: (v: PV, me: string) => void) => ((cb = f), () => true),
    onError: () => () => true,
    act: vi.fn(),
  } as unknown as GameClient<View> & { act: ReturnType<typeof vi.fn> };
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  mount(root, client);
  return { root, client, show: (v: PV) => cb!(v, me) };
}

const cells = (root: HTMLElement) => [...root.querySelectorAll<HTMLButtonElement>('[data-grid] button')];
const status = (root: HTMLElement) => root.querySelector('[role="status"]')!.textContent;

describe('murmures ui', () => {
  beforeEach(() => document.body.replaceChildren());

  it('renders a 5×5 grid of buttons with spoken labels', () => {
    const { root, show } = setup('2');
    show(view('2', { revealed: [null, 'neutre', ...Array<null>(23).fill(null)] }));
    const btns = cells(root);
    expect(btns).toHaveLength(25);
    expect(btns[0]!.getAttribute('aria-label')).toBe('fleuve');
    expect(btns[1]!.getAttribute('aria-label')).toBe('mot1, révélé : neutre');
  });

  it('disables the grid for a guesser whose team is not playing', () => {
    const { root, client, show } = setup('3');
    show(view('3', { phase: 'devine', clue: { word: 'eau', count: 2 }, guessesLeft: 3 }, { active: ['2'] }));
    expect(cells(root).every((b) => b.getAttribute('aria-disabled') === 'true')).toBe(true);
    cells(root)[0]!.click();
    expect(client.act).not.toHaveBeenCalled();
    expect(status(root)).toBe("L'équipe Ambre joue");
  });

  it('lets the captain give a clue in the indice phase', () => {
    const { root, client, show } = setup('0');
    show(view('0'));
    expect(root.querySelector('form')!.hidden).toBe(false);
    root.querySelector<HTMLInputElement>('input')!.value = '  rivière ';
    root.querySelector<HTMLSelectElement>('select')!.value = '3';
    [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === "Donner l'indice")!.click();
    expect(client.act).toHaveBeenCalledWith('clue', { word: 'rivière', count: 3 });
    expect(root.querySelector<HTMLInputElement>('input')!.value).toBe('  rivière ');
  });

  it('sends the clue on Enter in the input (no form submission in the sandbox)', () => {
    const { root, client, show } = setup('0');
    show(view('0'));
    const input = root.querySelector<HTMLInputElement>('input')!;
    input.value = 'rivière';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(client.act).toHaveBeenCalledWith('clue', { word: 'rivière', count: 1 });
  });

  it('sends a guess when a guesser of the playing team clicks a cell', () => {
    const { root, client, show } = setup('2');
    show(view('2', { phase: 'devine', clue: { word: 'eau', count: 2 }, guessesLeft: 3 }, { active: ['2'] }));
    expect(root.textContent).toContain('eau');
    expect(root.textContent).toContain('Encore 3 essais');
    expect(status(root)).toBe('À ton équipe de deviner');
    cells(root)[4]!.click();
    expect(client.act).toHaveBeenCalledWith('guess', { index: 4 });
  });

  it('shows « On s\'arrête là » only after a guess', () => {
    const { root, client, show } = setup('2');
    const stop = () =>
      [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === "On s'arrête là")!;
    show(view('2', { phase: 'devine', clue: { word: 'eau', count: 2 }, guessesLeft: 3 }, { active: ['2'] }));
    expect(stop().hidden).toBe(true);
    show(view('2', { phase: 'devine', clue: { word: 'eau', count: 2 }, guessesLeft: 2 }, { active: ['2'] }));
    expect(stop().hidden).toBe(false);
    stop().click();
    expect(client.act).toHaveBeenCalledWith('stop', {});
  });

  it('renders the key for the captain and nothing of it for a guesser', () => {
    const cap = setup('0');
    cap.show(view('0'));
    expect(cap.root.textContent).toContain('à Ambre');
    expect(cap.root.querySelectorAll('.mm-key-piege')).toHaveLength(1);
    const guesser = setup('2');
    guesser.show(view('2'));
    expect(guesser.root.textContent).not.toContain('à Ambre');
    expect(guesser.root.querySelector('[class*="mm-key"]')).toBeNull();
    expect(status(guesser.root)).toBe('Ton capitaine réfléchit…');
  });

  it('takes member names from nameOf and marks captain and me', () => {
    const { root, client, show } = setup('2');
    show(view('2'));
    expect(client.nameOf).toHaveBeenCalledWith('3');
    expect(root.textContent).toContain('Noa');
    expect(root.textContent).toContain('Lou (toi)');
    expect(root.textContent).toContain('capitaine');
  });

  it('announces the winner, shows the key to all and freezes the grid', () => {
    const { root, show } = setup('3');
    show(
      view('3', { key: KEY, log: ['a', 'b', 'c', 'd', 'e', 'f'] }, { active: [], result: { winners: ['0', '2'] } }),
    );
    expect(status(root)).toBe("L'équipe Ambre gagne !");
    expect(root.textContent).toContain('à Azur');
    expect([...root.querySelectorAll('[data-log] li')].map((l) => l.textContent)).toEqual(['b', 'c', 'd', 'e', 'f']);
    expect(cells(root).every((b) => b.getAttribute('aria-disabled') === 'true')).toBe(true);
    expect(root.querySelector('form')!.hidden).toBe(true);
  });
});
