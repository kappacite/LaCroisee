import { describe, expect, it } from 'vitest';
import { applyAction, createMatch, deterministic, replay, ReplayError } from '../src/index.js';
import type { LoggedAction } from '../src/index.js';
import { counter } from './fixtures/counter.js';

const opts = { playerCount: 2, seed: 'abc' };
const log: LoggedAction[] = [
  { player: '0', name: 'add', payload: { n: 1 } },
  { player: '1', name: 'add', payload: { n: 2 } },
  { player: '0', name: 'add', payload: { n: 3 } },
  { player: '1', name: 'add', payload: { n: 1 } },
  { player: '0', name: 'add', payload: { n: 2 } },
  { player: '1', name: 'add', payload: { n: 2 } },
];

describe('replay', () => {
  it('reproduces the live state bit-for-bit', () => {
    let m = createMatch(counter, opts);
    for (const a of log) {
      const r = applyAction(counter, m, a.player, { name: a.name, payload: a.payload });
      if (!r.ok) throw new Error(r.error.message);
      m = r.match;
    }
    expect(JSON.stringify(replay(counter, opts, log))).toBe(JSON.stringify(m));
  });

  it('throws ReplayError with index and code on an illegal action', () => {
    const bad = [log[0]!, log[1]!, { player: '0', name: 'nope', payload: {} }];
    try {
      replay(counter, opts, bad);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ReplayError);
      expect((e as ReplayError).index).toBe(2);
      expect((e as ReplayError).code).toBeTruthy();
      expect((e as ReplayError).name).toBe('ReplayError');
    }
  });
});

describe('deterministic', () => {
  it('forbids Math.random, Date.now, new Date() and restores after', () => {
    expect(() => deterministic(() => Math.random())).toThrow(/Math\.random/);
    expect(() => deterministic(() => Date.now())).toThrow(/Date\.now/);
    expect(() => deterministic(() => new Date())).toThrow(/Date/);
    expect(typeof Math.random()).toBe('number');
    expect(typeof Date.now()).toBe('number');
  });

  it('restores even if fn throws its own error', () => {
    expect(() => deterministic(() => { throw new Error('boom'); })).toThrow('boom');
    expect(typeof Math.random()).toBe('number');
  });

  it('allows new Date(arg), Date.UTC, Date.parse, keeps instanceof', () => {
    deterministic(() => {
      const d = new Date(0);
      expect(d.getTime()).toBe(0);
      expect(d instanceof Date).toBe(true);
      expect(Date.UTC(1970, 0, 1)).toBe(0);
      expect(Date.parse('1970-01-01T00:00:00Z')).toBe(0);
    });
  });

  it('is re-entrant', () => {
    deterministic(() => {
      deterministic(() => 1);
      expect(() => Math.random()).toThrow();
    });
    expect(typeof Math.random()).toBe('number');
  });

  it('returns fn result', () => {
    expect(deterministic(() => 42)).toBe(42);
  });
});
