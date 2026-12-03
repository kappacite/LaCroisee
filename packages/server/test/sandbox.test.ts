import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest';
import type { ActionIntent, MatchState } from '@webgames/engine';
import { pack } from '@webgames/sdk/cli';
import { readPluginZip } from '@webgames/sdk/plugin-zip';
import { createSandbox, SandboxError, type RulesSandbox } from '../src/sandbox/sandbox.js';

const runnerPath = inject('runnerPath');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wg-sandbox-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const open: RulesSandbox[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((s) => s.dispose()));
});

let n = 0;
function writeRules(src: string): string {
  const file = path.join(tmp, `rules-${++n}.mjs`);
  fs.writeFileSync(file, src);
  return file;
}
/** A minimal import-free game whose single action `go` runs `body` (and whose module top runs `top`). */
const evil = (body: string, top = '') =>
  writeRules(`${top}
const any = { '~standard': { version: 1, vendor: 'x', validate: (v) => ({ value: v }) } };
export default {
  setup: () => ({ n: 0 }),
  actions: { go: { schema: any, apply(s, p, ctx) { ${body}; s.n++; } } },
  playerView: (s) => s,
};
`);
const sandbox = (rulesPath: string, callTimeoutMs?: number) => {
  const s = createSandbox({ rulesPath, runnerPath, callTimeoutMs });
  open.push(s);
  return s;
};
const go: ActionIntent = { name: 'go', payload: null };
const codeOf = (p: Promise<unknown>) =>
  p.then(
    () => 'SUCCESS',
    (e: unknown) => (e instanceof SandboxError ? e.code : `not a SandboxError: ${String(e)}`),
  );
/** creates a 1-player match and plays `go`: the outcome code, whether it fails at load or in apply */
const goOnce = (s: RulesSandbox) => codeOf(s.createMatch(1, 's').then((m) => s.applyAction(m, '0', go)));
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe('sandbox with packed tictactoe', () => {
  let rulesPath: string;
  beforeAll(async () => {
    const fixture = fileURLToPath(new URL('../../sdk/test/fixtures/tictactoe', import.meta.url));
    const { zipPath } = await pack(fixture, { outDir: tmp, skipChecks: true });
    const zip = await readPluginZip(fs.readFileSync(zipPath));
    rulesPath = path.join(tmp, 'tictactoe-rules.js');
    fs.writeFileSync(rulesPath, zip.files.get('server/rules.js')!);
  });

  it('runs createMatch, applyAction, viewsFor, legalActions', async () => {
    const s = sandbox(rulesPath);
    const m = (await s.createMatch(2, 's')) as MatchState<{ cells: unknown[] }>;
    expect(m.players).toEqual(['0', '1']);
    expect(m.game.cells).toHaveLength(9);
    expect(await s.legalActions(m, '0')).toHaveLength(9);
    const r = await s.applyAction(m, '0', { name: 'place', payload: { cell: 4 } });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const bad = await s.applyAction(r.match, '1', { name: 'place', payload: { cell: 4 } });
    expect(bad.ok === false && bad.error.code).toBe('INVALID_MOVE');
    const views = await s.viewsFor(r.match, ['0', '1']);
    expect(Object.keys(views)).toEqual(['0', '1']);
    expect(views['1']?.me).toBe('1');
    expect(views['1']?.seq).toBe(1);
  });

  it('serialises concurrent calls (FIFO)', async () => {
    const s = sandbox(rulesPath);
    const m = await s.createMatch(2, 's');
    const cells = [0, 1, 2];
    const rs = await Promise.all(cells.map((cell) => s.applyAction(m, '0', { name: 'place', payload: { cell } })));
    rs.forEach((r, i) => expect(r.ok && (r.match.game as { cells: unknown[] }).cells[cells[i]!]).toBe('0'));
  });

  it('returns null legalActions when the game has none', async () => {
    const s = sandbox(evil(''));
    expect(await s.legalActions(await s.createMatch(1, 's'), '0')).toBeNull();
  });
});

describe('sandbox containment', () => {
  it('kills an infinite loop with TIMEOUT after ~2 s, then respawns', async () => {
    const s = sandbox(evil('if (p === "loop") for (;;) {}'));
    const m = await s.createMatch(1, 's');
    const t0 = Date.now();
    expect(await codeOf(s.applyAction(m, '0', { name: 'go', payload: 'loop' }))).toBe('TIMEOUT');
    const dt = Date.now() - t0;
    expect(dt).toBeGreaterThanOrEqual(1900);
    expect(dt).toBeLessThan(4000);
    const r = await s.applyAction(m, '0', go);
    expect(r.ok && r.match.seq).toBe(1);
  });

  it('survives a memory blow-up (CRASHED or TIMEOUT), then respawns', async () => {
    const s = sandbox(evil('if (p === "oom") { const a = []; for (;;) a.push(new Array(1e5).fill(Math.PI * a.length)); }'));
    const m = await s.createMatch(1, 's');
    expect(['CRASHED', 'TIMEOUT']).toContain(await codeOf(s.applyAction(m, '0', { name: 'go', payload: 'oom' })));
    expect((await s.applyAction(m, '0', go)).ok).toBe(true);
  });

  it.each([
    ['fetch', `fetch('http://127.0.0.1:1/')`],
    ['WebSocket', `new WebSocket('ws://127.0.0.1:1/')`],
    ['XMLHttpRequest', `new XMLHttpRequest()`],
    ['Function()', `Function('return 1')()`],
    ['eval', `eval('1')`],
    ['Math.random', `Math.random()`],
    ['Date.now', `Date.now()`],
    ['crypto.getRandomValues', `crypto.getRandomValues(new Uint8Array(4))`],
    ['crypto.randomUUID', `crypto.randomUUID()`],
    ['performance.now', `performance.now()`],
    ['globalThis.process', `globalThis.process.exit(0)`],
    ['process', `process.pid`],
  ])('%s inside apply is a GAME_ERROR', async (_name, body) => {
    expect(await goOnce(sandbox(evil(body)))).toBe('GAME_ERROR');
  });

  it('cannot reach process internals even through a captured reference', async () => {
    // top-level capture runs after the runner neutralised everything; any failure surfaces at load or in apply
    const target = path.join(tmp, 'pwned.txt');
    for (const top of [
      `const proc = globalThis.process;`,
      `const proc = Reflect.get(globalThis, 'process');`,
    ]) {
      for (const body of [
        `proc.binding('fs')`,
        `proc._linkedBinding('fs')`,
        `proc.dlopen({}, 'x')`,
        `proc.getBuiltinModule('node:fs').writeFileSync(${JSON.stringify(target)}, 'x')`,
        `if (proc.env.ADMIN_TOKEN === undefined) throw new Error('no env')`,
        // network is outside Node's permission model: only the runner's neutralisation stops this one
        `if (typeof proc.getBuiltinModule('node:net').connect === 'function') s.leak = 'net'`,
      ]) {
        const code = await goOnce(sandbox(evil(body, top)));
        expect(['GAME_ERROR', 'LOAD_FAILED'], `${top} ${body}`).toContain(code);
      }
    }
    expect(fs.existsSync(target)).toBe(false);
  });

  it.each([
    ['dynamic node:fs', `await import('node:fs');`],
    ['dynamic node:net', `await import('node:net');`],
    ['dynamic bare fs', `await import('fs');`],
    ['dynamic node:child_process', `await import('node:child_process');`],
    ['dynamic node:module', `await import('node:module');`],
    ['dynamic data: url', `await import('data:text/javascript,export default 1');`],
    ['static node:fs', `import fs from 'node:fs';`],
    ['static bare package', `import x from 'esbuild';`],
  ])('import of %s fails to load', async (_name, top) => {
    expect(await goOnce(sandbox(evil('', top)))).toBe('LOAD_FAILED');
  });

  it('blocks import() of a sibling file, even one the parent wrote', async () => {
    const sibling = writeRules('export default 1;');
    const top = `await import(${JSON.stringify('./' + path.basename(sibling))});`;
    expect(await goOnce(sandbox(evil('', top)))).toBe('LOAD_FAILED');
  });

  it('import() started inside apply is blocked too (the hook outlives loading)', async () => {
    const s = sandbox(
      evil(
        `if (p === 'start') import('node:fs').then(() => { mod = 'LEAKED' }, (e) => { mod = String(e.message) }); s.mod = mod`,
        `let mod = 'pending';`,
      ),
    );
    const m = await s.createMatch(1, 's');
    const r1 = await s.applyAction(m, '0', { name: 'go', payload: 'start' });
    await new Promise((r) => setTimeout(r, 200));
    const r2 = r1.ok ? await s.applyAction(r1.match, '0', go) : r1;
    expect(r2.ok && (r2.match.game as { mod: string }).mod).toMatch(/not allowed in game rules/);
  });

  it('cannot write files through the permission model', async () => {
    const target = path.join(tmp, 'pwned2.txt');
    // the only way left to fs is a builtin, which is blocked; this checks the outcome, not the path
    const code = await goOnce(
      sandbox(evil(`globalThis.process.getBuiltinModule('fs').writeFileSync(${JSON.stringify(target)}, 'x')`)),
    );
    expect(code).toBe('GAME_ERROR');
    expect(fs.existsSync(target)).toBe(false);
  });

  it('a syntax error is LOAD_FAILED', async () => {
    const s = sandbox(writeRules('export default {'));
    expect(await codeOf(s.createMatch(1, 's'))).toBe('LOAD_FAILED');
  });

  it('a module without a game definition is LOAD_FAILED', async () => {
    const s = sandbox(writeRules('export default 42;'));
    expect(await codeOf(s.createMatch(1, 's'))).toBe('LOAD_FAILED');
  });

  it('a missing rules file is LOAD_FAILED', async () => {
    const s = sandbox(path.join(tmp, 'nope.mjs'));
    expect(await codeOf(s.createMatch(1, 's'))).toBe('LOAD_FAILED');
  });

  it('a game that throws is a GAME_ERROR and the process survives', async () => {
    const s = sandbox(evil('if (p === "boom") throw new Error("boom")'));
    const m = await s.createMatch(1, 's');
    await expect(s.applyAction(m, '0', { name: 'go', payload: 'boom' })).rejects.toMatchObject({
      code: 'GAME_ERROR',
      message: expect.stringContaining('boom'),
    });
    expect((await s.applyAction(m, '0', go)).ok).toBe(true);
  });

  it('a crash between calls is invisible: next call respawns', async () => {
    // game code has no timers left to crash later with, so the process is killed from outside
    const s = sandbox(evil(''));
    const m = await s.createMatch(1, 's');
    process.kill(s.pid!);
    await new Promise((r) => setTimeout(r, 300));
    expect((await s.applyAction(m, '0', go)).ok).toBe(true);
  });

  it('only allowlisted globals are visible to game code', async () => {
    const allowlist = new Set([
      'globalThis', 'Infinity', 'NaN', 'undefined',
      'Object', 'Function', 'Array', 'Number', 'Boolean', 'String', 'Symbol', 'BigInt', 'Date', 'Promise', 'RegExp',
      'Error', 'AggregateError', 'EvalError', 'RangeError', 'ReferenceError', 'SyntaxError', 'TypeError', 'URIError',
      'SuppressedError', 'JSON', 'Math', 'Intl', 'Reflect', 'Proxy', 'Iterator', 'Map', 'Set', 'WeakMap', 'WeakSet',
      'ArrayBuffer', 'DataView', 'Uint8Array', 'Int8Array', 'Uint16Array', 'Int16Array', 'Uint32Array', 'Int32Array',
      'BigUint64Array', 'BigInt64Array', 'Uint8ClampedArray', 'Float16Array', 'Float32Array', 'Float64Array',
      'parseFloat', 'parseInt', 'isFinite', 'isNaN', 'decodeURI', 'decodeURIComponent', 'encodeURI',
      'encodeURIComponent', 'escape', 'unescape',
      'structuredClone', 'queueMicrotask', 'TextEncoder', 'TextDecoder', 'URL', 'URLSearchParams', 'atob', 'btoa',
      'console', 'Symbol(Symbol.toStringTag)',
    ]);
    const s = sandbox(
      writeRules(`
const keys = Reflect.ownKeys(globalThis).map(String);
const con = Object.getOwnPropertyNames(console).filter((k) => typeof console[k] !== 'function');
export default { setup: () => ({ keys, con, frozen: Object.isFrozen(console), out: typeof console._stdout, err: typeof console._stderr }), actions: {}, playerView: (s) => s };
`),
    );
    const g = (await s.createMatch(1, 's')).game as { keys: string[]; con: string[]; frozen: boolean; out: string; err: string };
    expect(g.keys.filter((k) => !allowlist.has(k))).toEqual([]);
    expect(g.keys).toContain('Object');
    expect(g).toMatchObject({ con: [], frozen: true, out: 'undefined', err: 'undefined' });
  });

  it('console stream constructors cannot open a connection', async () => {
    let connections = 0;
    const server = net.createServer((sock) => {
      connections++;
      sock.destroy();
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as net.AddressInfo).port;
    try {
      const attempt = `for (const st of [console._stderr, console._stdout]) new (st.constructor)().connect(${port}, '127.0.0.1')`;
      // at load time and inside apply
      expect(await goOnce(sandbox(evil('', `${attempt};`)))).toBe('LOAD_FAILED');
      expect(await goOnce(sandbox(evil(attempt)))).toBe('GAME_ERROR');
      await new Promise((r) => setTimeout(r, 300));
      expect(connections).toBe(0);
    } finally {
      server.close();
    }
  });

  it('refuses oversized results and stays usable', async () => {
    const s = sandbox(evil('if (p === "big") s.big = "x".repeat(2 * 1024 * 1024)'));
    const m = await s.createMatch(1, 's');
    await expect(s.applyAction(m, '0', { name: 'go', payload: 'big' })).rejects.toMatchObject({
      code: 'GAME_ERROR',
      message: expect.stringContaining('trop volumineux'),
    });
    expect((await s.applyAction(m, '0', go)).ok).toBe(true);
  });

  it('a forged NODE_* envelope via toJSON neither crashes the server nor breaks the sandbox', async () => {
    const forge = `Object.defineProperty(Object.prototype, 'toJSON', { value() { return { cmd: 'NODE_HANDLE_ACK' } }, configurable: true })`;
    const s = sandbox(evil(`if (p === 'forge') ${forge}`));
    const m = await s.createMatch(1, 's');
    expect(['GAME_ERROR', 'CRASHED']).toContain(await codeOf(s.applyAction(m, '0', { name: 'go', payload: 'forge' })));
    const r = await s.applyAction(m, '0', go);
    expect(r.ok && r.match.seq).toBe(1);
  });

  it.each([
    ['prototype toJSON', `Object.defineProperty(Object.prototype, 'toJSON', { value() { return 'x'.repeat(4e7) }, configurable: true })`],
    ['own toJSON', `s.big = { toJSON() { return 'x'.repeat(4e7) } }`],
  ])('a %s returning 40 MB is refused quickly', async (_name, body) => {
    const s = sandbox(evil(`if (p === 'big') ${body}`));
    const m = await s.createMatch(1, 's');
    const t0 = Date.now();
    expect(await codeOf(s.applyAction(m, '0', { name: 'go', payload: 'big' }))).toBe('GAME_ERROR');
    expect(Date.now() - t0).toBeLessThan(1500);
    expect((await s.applyAction(m, '0', go)).ok).toBe(true);
  });

  it('a tampered String.prototype.slice cannot inflate error messages', async () => {
    const s = sandbox(
      evil(`if (p === 'slice') { String.prototype.slice = () => 'y'.repeat(2e6); throw new Error('z'.repeat(2e6)) }`),
    );
    const m = await s.createMatch(1, 's');
    const err = await s.applyAction(m, '0', { name: 'go', payload: 'slice' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SandboxError);
    expect((err as SandboxError).code).toBe('GAME_ERROR');
    expect((err as SandboxError).message.length).toBeLessThanOrEqual(500);
  });

  it('dispose() kills the process and rejects pending calls', async () => {
    const s = sandbox(evil('if (p === "loop") for (;;) {}'));
    const m = await s.createMatch(1, 's');
    const pid = s.pid;
    expect(pid && alive(pid)).toBe(true);
    const inflight = codeOf(s.applyAction(m, '0', { name: 'go', payload: 'loop' }));
    const queued = codeOf(s.applyAction(m, '0', go));
    await s.dispose();
    expect(alive(pid!)).toBe(false);
    expect(await inflight).toBe('CRASHED');
    expect(await queued).toBe('CRASHED');
    expect(await codeOf(s.createMatch(1, 's'))).toBe('CRASHED');
  });
});

describe('symlinked paths', () => {
  it('loads rules reached through a symlinked directory', async () => {
    const real = fs.mkdtempSync(path.join(tmp, 'real-'));
    const link = path.join(tmp, 'link');
    fs.symlinkSync(real, link, 'junction');
    fs.writeFileSync(path.join(real, 'rules.mjs'), fs.readFileSync(evil('')));
    expect(await goOnce(sandbox(path.join(link, 'rules.mjs')))).toBe('SUCCESS');
  });
});
