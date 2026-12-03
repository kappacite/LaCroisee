import { describe, expect, it } from 'vitest';
import { createTestMatch } from '@webgames/sdk/testing';
import { buildDeck, isDigit, type Card, type Color, type Value } from './cards.js';
import game from './rules.js';

const deck = buildDeck();
const card = (value: Value, color: Color | null, nth = 0): Card =>
  deck.filter((c) => c.value === value && c.color === color)[nth]!;

/** Forces a position: player hands, top of the discard and current color (tests only). */
function force(
  m: ReturnType<typeof newMatch>,
  opts: { hands?: Record<string, Card[]>; top?: Card; color?: Color },
) {
  const s = m.state;
  Object.assign(s.hands, opts.hands ?? {});
  if (opts.top) {
    s.pile.discard = [opts.top];
    s.color = opts.color ?? opts.top.color!;
  }
}
const newMatch = (players = 3, seed = 'r') => createTestMatch(game, { players, seed });

describe('cards', () => {
  it('buildDeck: 108 cards, 25 per color, 8 jokers, unique ids', () => {
    const d = buildDeck();
    expect(d).toHaveLength(108);
    for (const c of ['rouge', 'bleu', 'jaune', 'vert']) expect(d.filter((x) => x.color === c)).toHaveLength(25);
    expect(d.filter((x) => x.color === null)).toHaveLength(8);
    expect(new Set(d.map((x) => x.id)).size).toBe(108);
    expect(d.map((x) => x.id)).toEqual([...Array(108).keys()]);
  });
});

describe('ricochet rules', () => {
  it('setup: 7 cards each, top is a digit, color follows it, player 0 starts', () => {
    for (const seed of ['a', 'b', 'c', 'd', 'e']) {
      const m = newMatch(4, seed);
      for (const p of ['0', '1', '2', '3']) expect(m.state.hands[p]).toHaveLength(7);
      const top = m.state.pile.discard.at(-1)!;
      expect(isDigit(top)).toBe(true);
      expect(m.state.color).toBe(top.color);
      expect(m.state.pile.draw.length + m.state.pile.discard.length).toBe(108 - 28);
      expect(m.active).toEqual(['0']);
    }
  });

  it('plays a matching card; refuses a non-matching one', () => {
    const m = newMatch();
    force(m, { hands: { '0': [card('5', 'bleu'), card('7', 'rouge'), card('9', 'jaune')] }, top: card('7', 'vert') });
    const bad = m.tryAct('0', 'play', { card: card('5', 'bleu').id });
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.error.code).toBe('INVALID_MOVE');
      expect(bad.error.message).toContain('Cette carte ne se pose pas sur');
    }
    const notMine = m.tryAct('0', 'play', { card: card('1', 'vert').id });
    expect(!notMine.ok && notMine.error.message).toBe("Cette carte n'est pas dans ta main");
    m.act('0', 'play', { card: card('7', 'rouge').id });
    expect(m.state.pile.discard.at(-1)).toEqual(card('7', 'rouge'));
    expect(m.state.color).toBe('rouge');
    expect(m.state.hands['0']).toHaveLength(2);
    expect(m.active).toEqual(['1']);
  });

  it('joker without color is refused; with color sets the color', () => {
    const m = newMatch();
    force(m, { hands: { '0': [card('joker', null), card('1', 'bleu')] }, top: card('7', 'vert') });
    const r = m.tryAct('0', 'play', { card: card('joker', null).id });
    expect(!r.ok && r.error.message).toBe('Choisis une couleur pour le joker');
    m.act('0', 'play', { card: card('joker', null).id, color: 'jaune' });
    expect(m.state.color).toBe('jaune');
    expect(m.active).toEqual(['1']);
  });

  it('color on a coloured card is refused', () => {
    const m = newMatch();
    force(m, { hands: { '0': [card('7', 'rouge'), card('1', 'bleu')] }, top: card('7', 'vert') });
    const r = m.tryAct('0', 'play', { card: card('7', 'rouge').id, color: 'bleu' });
    expect(!r.ok && r.error.message).toBe('Pas de couleur à choisir pour cette carte');
  });

  for (const value of ['passe', '+2'] as const) {
    it(`${value} with 2 players: same player plays again`, () => {
      const m = newMatch(2);
      force(m, { hands: { '0': [card(value, 'vert'), card('1', 'bleu')] }, top: card('7', 'vert') });
      m.act('0', 'play', { card: card(value, 'vert').id });
      expect(m.active).toEqual(['0']);
      expect(m.state.hands['1']).toHaveLength(value === '+2' ? 9 : 7);
    });

    it(`${value} with 3 players and direction -1: 0 -> 1`, () => {
      const m = newMatch();
      force(m, { hands: { '0': [card(value, 'vert'), card('1', 'bleu')] }, top: card('7', 'vert') });
      m.state.direction = -1;
      m.act('0', 'play', { card: card(value, 'vert').id });
      expect(m.active).toEqual(['1']);
      expect(m.state.hands['2']).toHaveLength(value === '+2' ? 9 : 7);
      expect(m.state.hands['1']).toHaveLength(7);
    });
  }

  it('passe with 3 players: 0 -> 2', () => {
    const m = newMatch();
    force(m, { hands: { '0': [card('passe', 'vert'), card('1', 'bleu')] }, top: card('7', 'vert') });
    m.act('0', 'play', { card: card('passe', 'vert').id });
    expect(m.active).toEqual(['2']);
  });

  it('demi-tour with 3 players: 0 -> 2, then direction -1', () => {
    const m = newMatch();
    force(m, { hands: { '0': [card('demi-tour', 'vert'), card('1', 'bleu')] }, top: card('7', 'vert') });
    m.act('0', 'play', { card: card('demi-tour', 'vert').id });
    expect(m.active).toEqual(['2']);
    expect(m.state.direction).toBe(-1);
    force(m, { hands: { '2': [card('3', 'vert'), card('1', 'bleu')] } });
    m.act('2', 'play', { card: card('3', 'vert').id });
    expect(m.active).toEqual(['1']);
  });

  it('demi-tour with 2 players: same player plays again', () => {
    const m = newMatch(2);
    force(m, { hands: { '0': [card('demi-tour', 'vert'), card('1', 'bleu')] }, top: card('7', 'vert') });
    m.act('0', 'play', { card: card('demi-tour', 'vert').id });
    expect(m.active).toEqual(['0']);
  });

  it('+2: next player has 9 cards and skips their turn', () => {
    const m = newMatch();
    force(m, { hands: { '0': [card('+2', 'vert'), card('1', 'bleu')] }, top: card('7', 'vert') });
    m.act('0', 'play', { card: card('+2', 'vert').id });
    expect(m.state.hands['1']).toHaveLength(9);
    expect(m.active).toEqual(['2']);
  });

  it('joker+4: next player draws 4 and skips', () => {
    const m = newMatch();
    force(m, { hands: { '0': [card('joker+4', null), card('1', 'bleu')] }, top: card('7', 'vert') });
    m.act('0', 'play', { card: card('joker+4', null).id, color: 'rouge' });
    expect(m.state.hands['1']).toHaveLength(11);
    expect(m.state.color).toBe('rouge');
    expect(m.active).toEqual(['2']);
  });

  it('after drawing, only the drawn card may be played; draw twice is refused', () => {
    const m = newMatch();
    force(m, { hands: { '0': [card('7', 'rouge')] }, top: card('7', 'vert') });
    m.state.pile.draw.push(card('2', 'vert', 1));
    const passFirst = m.tryAct('0', 'pass', {});
    expect(!passFirst.ok && passFirst.error.message).toBe("Pioche d'abord");
    m.act('0', 'draw', {});
    expect(m.state.phase).toBe('drawn');
    expect(m.state.drawnId).toBe(card('2', 'vert', 1).id);
    const other = m.tryAct('0', 'play', { card: card('7', 'rouge').id });
    expect(!other.ok && other.error.message).toBe('Tu ne peux jouer que la carte piochée');
    const again = m.tryAct('0', 'draw', {});
    expect(!again.ok && again.error.message).toBe('Tu as déjà pioché');
    m.act('0', 'play', { card: card('2', 'vert', 1).id });
    expect(m.state.phase).toBe('play');
    expect(m.active).toEqual(['1']);
  });

  it('draw then pass', () => {
    const m = newMatch();
    m.act('0', 'draw', {});
    expect(m.state.hands['0']).toHaveLength(8);
    m.act('0', 'pass', {});
    expect(m.state.phase).toBe('play');
    expect(m.state.drawnId).toBeNull();
    expect(m.active).toEqual(['1']);
  });

  it('empty draw pile and discard: draw -> drawn with null drawnId, only pass is legal', () => {
    const m = newMatch();
    m.state.pile.draw = [];
    m.state.pile.discard = [card('7', 'vert')];
    m.state.color = 'vert';
    m.act('0', 'draw', {});
    expect(m.state.phase).toBe('drawn');
    expect(m.state.drawnId).toBeNull();
    expect(m.state.hands['0']).toHaveLength(7);
    expect(game.legalActions!(m.state, '0')).toEqual([{ name: 'pass', payload: {} }]);
  });

  it('reshuffles the discard (keeping the top) when the draw pile is empty', () => {
    const m = newMatch();
    m.state.pile.draw = [];
    m.state.pile.discard = [card('3', 'bleu'), card('4', 'bleu'), card('7', 'vert')];
    m.state.color = 'vert';
    m.act('0', 'draw', {});
    expect(m.state.pile.discard).toEqual([card('7', 'vert')]);
    expect(m.state.pile.draw).toHaveLength(1);
  });

  it('seat out of turn -> NOT_ACTIVE', () => {
    const m = newMatch();
    const r = m.tryAct('1', 'draw', {});
    expect(!r.ok && r.error.code).toBe('NOT_ACTIVE');
    const ghost = m.tryAct('9', 'draw', {});
    expect(!ghost.ok && ghost.error.code).toBe('NOT_ACTIVE');
  });

  it('filtered view', () => {
    const m = newMatch();
    const v = m.view('1').view as unknown as Record<string, unknown>;
    expect(v).not.toHaveProperty('hands');
    expect(v).not.toHaveProperty('pile');
    expect(m.view('1').view.counts['0']).toBe(7);
    expect(m.view('1').view.hand).toEqual(m.state.hands['1']);
    expect(m.view('1').view.drawCount).toBe(m.state.pile.draw.length);
    m.act('0', 'draw', {});
    expect(m.view('0').view.drawnId).toBe(m.state.drawnId);
    expect(m.view('1').view.drawnId).toBeNull();
  });

  it('end: empty hand wins, scores are remaining card points', () => {
    const m = newMatch();
    force(m, {
      hands: {
        '0': [card('7', 'rouge')],
        '1': [card('3', 'bleu'), card('passe', 'jaune'), card('joker', null)],
        '2': [card('0', 'vert'), card('+2', 'rouge'), card('9', 'vert')],
      },
      top: card('7', 'vert'),
    });
    m.act('0', 'play', { card: card('7', 'rouge').id });
    expect(m.result).toEqual({ winners: ['0'], scores: { '0': 0, '1': 73, '2': 29 } });
    expect(game.legalActions!(m.state, '1')).toEqual([]);
  });

  it('every legal action is accepted; a sample of others is refused', () => {
    const base = () => {
      const m = newMatch();
      force(m, {
        hands: { '0': [card('7', 'rouge'), card('5', 'bleu'), card('2', 'vert'), card('joker', null), card('joker+4', null)] },
        top: card('7', 'vert'),
      });
      return m;
    };
    const legal = game.legalActions!(base().state, '0');
    const key = (a: { name: string; payload: unknown }) => JSON.stringify(a);
    // 7 rouge, 2 vert, joker x4, joker+4 x4, draw
    expect(legal).toHaveLength(11);
    for (const a of legal) expect(base().tryAct('0', a.name, a.payload).ok).toBe(true);
    const others = [
      { name: 'play', payload: { card: card('5', 'bleu').id } },
      { name: 'play', payload: { card: card('1', 'vert').id } },
      { name: 'play', payload: { card: card('joker', null).id } },
      { name: 'pass', payload: {} },
    ];
    for (const a of others) {
      expect(legal.map(key)).not.toContain(key(a));
      expect(base().tryAct('0', a.name, a.payload).ok).toBe(false);
    }
    // phase drawn
    const m = base();
    m.state.pile.draw.push(card('joker', null, 1));
    m.act('0', 'draw', {});
    const drawn = game.legalActions!(m.state, '0');
    expect(drawn).toHaveLength(5);
    for (const a of drawn) {
      const n = base();
      n.state.pile.draw.push(card('joker', null, 1));
      n.act('0', 'draw', {});
      expect(n.tryAct('0', a.name, a.payload).ok).toBe(true);
    }
    expect(m.tryAct('0', 'play', { card: card('7', 'rouge').id }).ok).toBe(false);
  });
});
