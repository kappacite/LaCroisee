import fixture from './fixtures/tictactoe/manifest.json' with { type: 'json' };
import { describe, expect, it } from 'vitest';
import { isEngineCompatible, parseManifest } from '../src/manifest.js';

const valid: Record<string, unknown> = fixture;
const withEntry = (e: object) => ({ ...valid, entry: { ...(valid.entry as object), ...e } });
const errs = (j: unknown) => { const r = parseManifest(j); return r.ok ? [] : r.errors; };

describe('parseManifest', () => {
  it('accepts the tictactoe manifest', () => {
    const r = parseManifest(valid);
    expect(r.ok).toBe(true);
  });
  it('rejects bad id', () => {
    expect(errs({ ...valid, id: 'Uno!' }).join('\n')).toMatch(/id/);
  });
  it('rejects min > max', () => {
    expect(errs({ ...valid, players: { min: 3, max: 2 } }).length).toBeGreaterThan(0);
  });
  it('rejects unknown keys', () => {
    expect(errs({ ...valid, extra: 1 }).length).toBeGreaterThan(0);
  });
  it('rejects non-exact version and bad engineApi', () => {
    expect(errs({ ...valid, version: '1.0' }).length).toBeGreaterThan(0);
    expect(errs({ ...valid, version: '^1.0.0' }).length).toBeGreaterThan(0);
    expect(errs({ ...valid, engineApi: 'not a range' }).length).toBeGreaterThan(0);
  });
  it('never throws on garbage', () => {
    expect(parseManifest(null).ok).toBe(false);
    expect(parseManifest(42).ok).toBe(false);
  });
  it('reports field path', () => {
    expect(errs(withEntry({ rules: '../x.js' })).join('\n')).toMatch(/entry\.rules: /);
  });
  it.each(['../x.js', '/abs.js', 'a\\b.js', 'a/./b.js', 'C:/x.js', 'a%2e%2e/x.js', 'a//b.js', 'a/../b.js', 'a\0b.js', ''])(
    'rejects path %j', (p) => {
      expect(errs(withEntry({ rules: p })).length).toBeGreaterThan(0);
    });
  it('enforces extensions', () => {
    expect(errs(withEntry({ rules: 'x.html' })).length).toBeGreaterThan(0);
    expect(errs(withEntry({ ui: 'x.js' })).length).toBeGreaterThan(0);
    expect(errs({ ...valid, thumbnail: 'x.gif' }).length).toBeGreaterThan(0);
    expect(errs({ ...valid, thumbnail: '../t.svg' }).length).toBeGreaterThan(0);
    expect(parseManifest({ ...valid, thumbnail: 'img/t.png' }).ok).toBe(true);
  });
});

describe('isEngineCompatible', () => {
  it('checks ranges', () => {
    expect(isEngineCompatible('^1.0.0')).toBe(true);
    expect(isEngineCompatible('^2.0.0')).toBe(false);
    expect(isEngineCompatible('^2.0.0', '2.1.0')).toBe(true);
  });
  it('is false on garbage', () => {
    expect(isEngineCompatible('garbage')).toBe(false);
  });
});
