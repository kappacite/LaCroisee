import { describe, expect, it } from 'vitest';
import { applyAction, createMatch, defineGame, viewFor } from '../src/index.js';
import type { TurnContext } from '../src/index.js';
import { counter } from './fixtures/counter.js';

const fresh = () => createMatch(counter, { playerCount: 2, seed: 's' });
const add = (n: unknown) => ({ name: 'add', payload: { n } });

describe('match', () => {
  it('createMatch', () => {
    const m = fresh();
    expect(m.players).toEqual(['0', '1']);
    expect(m.active).toEqual(['0']);
    expect(m.seq).toBe(0);
    expect(m.result).toBeUndefined();
  });

  it('valid action, input untouched', () => {
    const m = fresh();
    const before = JSON.parse(JSON.stringify(m));
    const r = applyAction(counter, m, '0', add(2));
    expect(r.ok && r.match.seq).toBe(1);
    expect(r.ok && r.match.active).toEqual(['1']);
    expect(r.ok && r.match.game.totals['0']).toBe(2);
    expect(m).toEqual(before);
  });

  it('error codes', () => {
    const m = fresh();
    const code = (r: ReturnType<typeof applyAction>) => (r.ok ? 'ok' : r.error.code);
    expect(code(applyAction(counter, m, '1', add(1)))).toBe('NOT_ACTIVE');
    expect(code(applyAction(counter, m, '0', { name: 'zzz', payload: {} }))).toBe('UNKNOWN_ACTION');
    expect(code(applyAction(counter, m, '0', add(9)))).toBe('INVALID_PAYLOAD');
    expect(code(applyAction(counter, m, '0', add(3)))).toBe('INVALID_MOVE');
  });

  it('invalid after mutation leaves match intact, message kept', () => {
    const g = defineGame<{ x: number }>({
      setup: () => ({ x: 0 }),
      actions: {
        bad: {
          schema: counter.actions.add.schema,
          apply(d, _p, ctx) {
            d.x = 5;
            ctx.invalid('nope');
          },
        },
      },
      playerView: (s) => s,
    });
    const m = createMatch(g, { playerCount: 2, seed: 's' });
    const before = JSON.parse(JSON.stringify(m));
    const r = applyAction(g, m, '0', { name: 'bad', payload: { n: 1 } });
    expect(r).toEqual({ ok: false, error: { code: 'INVALID_MOVE', message: 'nope' } });
    expect(m).toEqual(before);
  });

  it('async schema rejected', () => {
    const g = defineGame<{ x: number }>({
      setup: () => ({ x: 0 }),
      actions: {
        a: {
          schema: { '~standard': { version: 1, vendor: 't', validate: async () => ({ value: 1 }) } },
          apply() {},
        },
      },
      playerView: (s) => s,
    });
    const r = applyAction(g, createMatch(g, { playerCount: 1, seed: 's' }), '0', { name: 'a', payload: 1 });
    expect(!r.ok && r.error.code).toBe('INVALID_PAYLOAD');
    expect(!r.ok && r.error.message).toContain('async');
  });

  it('non-invalid errors propagate', () => {
    const g = defineGame<{ x: number }>({
      setup: () => ({ x: 0 }),
      actions: {
        a: {
          schema: { '~standard': { version: 1, vendor: 't', validate: (v: unknown) => ({ value: v }) } },
          apply() {
            throw new Error('boom');
          },
        },
      },
      playerView: (s) => s,
    });
    expect(() =>
      applyAction(g, createMatch(g, { playerCount: 1, seed: 's' }), '0', { name: 'a', payload: 1 }),
    ).toThrow('boom');
  });

  it('game over', () => {
    let m = fresh();
    // p0 plays 2, p1 plays 1 ... p0 reaches 10 first
    for (const n of [2, 1, 2, 1, 2, 1, 2, 1, 2]) {
      const p = m.active[0]!;
      const r = applyAction(counter, m, p, add(n));
      if (!r.ok) throw new Error(r.error.message);
      m = r.match;
    }
    expect(m.result?.winners).toEqual(['0']);
    expect(m.active).toEqual([]);
    const r = applyAction(counter, m, '0', add(1));
    expect(!r.ok && r.error.code).toBe('GAME_OVER');
  });

  it('viewFor hides others', () => {
    const r = applyAction(counter, fresh(), '0', add(2));
    if (!r.ok) throw new Error();
    const v = viewFor(counter, r.match, '1');
    expect(v.view.totals['0']).toBeNull();
    expect(v.me).toBe('1');
    expect(v.seq).toBe(1);
  });

  it('nextPlayer negative step, rng deterministic', () => {
    let next: TurnContext['nextPlayer'] | undefined;
    const g = defineGame<{ r: number[] }>({
      setup: (ctx) => {
        next = ctx.nextPlayer;
        return { r: ctx.random.shuffle([1, 2, 3, 4, 5]) };
      },
      actions: {},
      playerView: (s) => s,
    });
    const a = createMatch(g, { playerCount: 3, seed: 'x' });
    expect(next?.('0', -1)).toBe('2');
    expect(() => next?.('9')).toThrow(RangeError);
    expect(JSON.stringify(createMatch(g, { playerCount: 3, seed: 'x' }))).toBe(JSON.stringify(a));
  });

  it('ctx.active/players stored in state do not alias engine arrays', () => {
    type S = { seen: unknown[] };
    const g = defineGame({
      setup: (): S => ({ seen: [] }),
      actions: {
        go: {
          schema: { '~standard': { version: 1, vendor: 't', validate: (v: unknown) => ({ value: v }) } },
          apply(d, _p, ctx) {
            d.seen.push(ctx.active, ctx.players);
            ctx.setActive([ctx.nextPlayer(ctx.player)]);
          },
        },
      },
      playerView: (s) => s,
    });
    const step = (m: ReturnType<typeof createMatch<S>>, reload: boolean) => {
      const r = applyAction(g, reload ? JSON.parse(JSON.stringify(m)) : m, m.active[0]!, { name: 'go', payload: 0 });
      if (!r.ok) throw new Error(r.error.message);
      return r.match;
    };
    let a = createMatch(g, { playerCount: 2, seed: 's' });
    let b = a;
    for (let i = 0; i < 3; i++) {
      a = step(a, false);
      b = step(b, true);
    }
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('payload is isolated from caller and must be cloneable', () => {
    const payload = { n: 2 };
    const r = applyAction(counter, fresh(), '0', { name: 'add', payload });
    payload.n = 99;
    expect(r.ok && r.match.game.totals['0']).toBe(2);
    const bad = applyAction(counter, fresh(), '0', { name: 'add', payload: () => 1 });
    expect(!bad.ok && bad.error.code).toBe('INVALID_PAYLOAD');
  });
});
