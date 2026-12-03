import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../src/config.js';

const TOKEN = 'x'.repeat(32);
const ok = { ADMIN_TOKEN: TOKEN, ALLOWED_ORIGINS: 'http://localhost:5173, https://a.example/' };

describe('loadConfig', () => {
  it('applies defaults and normalises', () => {
    const c = loadConfig({ ...ok, WEB_DIR: resolve('does-not-exist-web-dir') });
    expect(c).toEqual({
      port: 3000,
      host: '0.0.0.0',
      dataDir: resolve('./data'),
      adminToken: TOKEN,
      allowedOrigins: ['http://localhost:5173', 'https://a.example'],
      purgeAfterDays: 7,
      webDir: null, // WEB_DIR points to a missing dir
      trustProxy: false,
      bundledPluginsDir: null,
    });
    expect(Object.isFrozen(c)).toBe(true);
  });
  it('returns WEB_DIR when it exists', () => {
    const dir = fs.mkdtempSync(join(tmpdir(), 'wg-cfg-'));
    try {
      expect(loadConfig({ ...ok, WEB_DIR: dir }).webDir).toBe(resolve(dir));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  it('reads TRUST_PROXY and BUNDLED_PLUGINS_DIR', () => {
    for (const [v, b] of [['1', true], ['true', true], ['0', false], ['false', false]] as const) expect(loadConfig({ ...ok, TRUST_PROXY: v }).trustProxy).toBe(b);
    expect(() => loadConfig({ ...ok, TRUST_PROXY: 'yes' })).toThrow(ConfigError);
    expect(loadConfig({ ...ok, BUNDLED_PLUGINS_DIR: 'games' }).bundledPluginsDir).toBe(resolve('games'));
  });
  it('reads overrides', () => {
    const c = loadConfig({ ...ok, PORT: '8080', HOST: '127.0.0.1', DATA_DIR: 'd', PURGE_AFTER_DAYS: '3' });
    expect([c.port, c.host, c.purgeAfterDays, c.dataDir]).toEqual([8080, '127.0.0.1', 3, resolve('d')]);
  });
  it('rejects missing or short ADMIN_TOKEN without leaking it', () => {
    expect(() => loadConfig({ ALLOWED_ORIGINS: ok.ALLOWED_ORIGINS })).toThrow(ConfigError);
    const short = 'secret-short-token';
    try {
      loadConfig({ ...ok, ADMIN_TOKEN: short });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ConfigError);
      expect((e as Error).message).toContain('ADMIN_TOKEN');
      expect((e as Error).message).not.toContain(short);
    }
  });
  it('rejects bad PORT / PURGE_AFTER_DAYS', () => {
    for (const PORT of ['abc', '-1', '65536', '1.5']) expect(() => loadConfig({ ...ok, PORT })).toThrow(/PORT/);
    expect(() => loadConfig({ ...ok, PURGE_AFTER_DAYS: '0' })).toThrow(/PURGE_AFTER_DAYS/);
  });
  it('rejects bad ALLOWED_ORIGINS', () => {
    for (const o of ['javascript:x', 'http://a/path', 'http://a/?q=1', 'http://a/#h', 'nope', '', ' , ']) {
      expect(() => loadConfig({ ...ok, ALLOWED_ORIGINS: o })).toThrow(ConfigError);
    }
    expect(() => loadConfig({ ADMIN_TOKEN: TOKEN })).toThrow(/ALLOWED_ORIGINS/);
  });
});
