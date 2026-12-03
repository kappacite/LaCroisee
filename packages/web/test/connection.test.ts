import { beforeEach, expect, test, vi } from 'vitest';
import { openConnection } from '../src/connection';

class FakeWS {
  static all: FakeWS[] = [];
  sent: string[] = [];
  onopen?: () => void;
  onmessage?: (e: { data: unknown }) => void;
  onclose?: (e: { code: number; reason: string }) => void;
  onerror?: () => void;
  constructor(public url: string) {
    FakeWS.all.push(this);
  }
  send(d: string) {
    this.sent.push(d);
  }
  close() {}
  open() {
    this.onopen?.();
  }
  msg(m: unknown) {
    this.onmessage?.({ data: typeof m === 'string' ? m : JSON.stringify(m) });
  }
  drop(code = 1006) {
    this.onclose?.({ code, reason: 'r' });
  }
}
const mk = () =>
  openConnection('tok', { url: 'ws://x/ws', WebSocketImpl: FakeWS as unknown as typeof WebSocket });
const last = () => FakeWS.all[FakeWS.all.length - 1]!;
const welcome = { v: 1, type: 'welcome', code: 'ABCD2345', seat: 's1' };

beforeEach(() => {
  FakeWS.all = [];
  vi.useFakeTimers();
});

test('auth envoyé à l’ouverture, open après welcome', () => {
  const c = mk();
  expect(c.state).toBe('connecting');
  last().open();
  expect(JSON.parse(last().sent[0]!)).toEqual({ v: 1, type: 'auth', token: 'tok' });
  expect(c.state).toBe('connecting');
  last().msg(welcome);
  expect(c.state).toBe('open');
});

test('lobby/view/error dispatchés, messages invalides ignorés', () => {
  const c = mk();
  const got: unknown[] = [];
  c.on('lobby', (l) => got.push(l));
  c.on('view', (v) => got.push(v));
  c.on('error', (e) => got.push(e));
  last().open();
  last().msg({ v: 1, type: 'lobby', lobby: { a: 1 } });
  last().msg({ v: 1, type: 'view', view: { b: 2 } });
  last().msg({ v: 1, type: 'error', code: 'X', message: 'm' });
  last().msg('pas du json');
  last().msg({ v: 2, type: 'view', view: {} });
  last().msg({ v: 1, type: 'view' });
  expect(got).toEqual([{ a: 1 }, { b: 2 }, { code: 'X', message: 'm' }]);
});

test('coupure 1006 -> reconnecting, nouvelle socket après 500 ms, auth renvoyé', () => {
  const c = mk();
  last().open();
  last().msg(welcome);
  last().drop(1006);
  expect(c.state).toBe('reconnecting');
  vi.advanceTimersByTime(499);
  expect(FakeWS.all).toHaveLength(1);
  vi.advanceTimersByTime(1);
  expect(FakeWS.all).toHaveLength(2);
  last().open();
  expect(JSON.parse(last().sent[0]!).type).toBe('auth');
  last().msg(welcome);
  expect(c.state).toBe('open');
});

test('back-off croissant, dernier répété, remis à zéro après welcome', () => {
  mk();
  for (const d of [500, 1000, 2000, 5000, 5000]) {
    last().drop();
    vi.advanceTimersByTime(d - 1);
    const n = FakeWS.all.length;
    vi.advanceTimersByTime(1);
    expect(FakeWS.all).toHaveLength(n + 1);
  }
  last().open();
  last().msg(welcome);
  last().drop();
  vi.advanceTimersByTime(500);
  expect(FakeWS.all).toHaveLength(7);
});

test('4401 et 4400 -> closed définitif, pas de nouvelle socket', () => {
  for (const code of [4401, 4400]) {
    FakeWS.all = [];
    const c = mk();
    const closed = vi.fn();
    const errs: { code: string }[] = [];
    c.on('closed', closed);
    c.on('error', (e) => errs.push(e));
    last().drop(code);
    expect(errs.map((e) => e.code)).toEqual([code === 4401 ? 'AUTH_REJECTED' : 'PROTOCOL']);
    expect(c.state).toBe('closed');
    expect(closed).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(60000);
    expect(FakeWS.all).toHaveLength(1);
  }
});

test('4408 (auth timeout) -> reconnexion sans AUTH_REJECTED', () => {
  const c = mk();
  const errs: { code: string }[] = [];
  c.on('error', (e) => errs.push(e));
  last().drop(4408);
  expect(c.state).toBe('reconnecting');
  vi.advanceTimersByTime(500);
  expect(FakeWS.all).toHaveLength(2);
  expect(errs.map((e) => e.code)).not.toContain('AUTH_REJECTED');
});

test('act avec payload non sérialisable -> ACTION_REJECTED local, rien envoyé', () => {
  const c = mk();
  const errs: { code: string; message: string }[] = [];
  c.on('error', (e) => errs.push(e));
  last().open();
  last().msg(welcome);
  const n = last().sent.length;
  c.act('x', 1n);
  expect(errs).toEqual([{ code: 'ACTION_REJECTED', message: 'Action invalide' }]);
  expect(last().sent).toHaveLength(n);
});

test('4429 -> reconnexion', () => {
  const c = mk();
  last().drop(4429);
  expect(c.state).toBe('reconnecting');
  vi.advanceTimersByTime(500);
  expect(FakeWS.all).toHaveLength(2);
});

test('act/start hors ligne -> OFFLINE, rien envoyé', () => {
  const c = mk();
  const errs: { code: string }[] = [];
  c.on('error', (e) => errs.push(e));
  last().open();
  c.act('x', 1);
  c.start();
  expect(errs.map((e) => e.code)).toEqual(['OFFLINE', 'OFFLINE']);
  expect(last().sent).toHaveLength(1);
  last().msg(welcome);
  c.act('x', 1);
  c.start();
  expect(last().sent.slice(1).map((s) => JSON.parse(s))).toEqual([
    { v: 1, type: 'action', name: 'x', payload: 1 },
    { v: 1, type: 'start' },
  ]);
});

test('close() -> plus de reconnexion, appels ignorés', () => {
  const c = mk();
  const errs = vi.fn();
  c.on('error', errs);
  last().drop();
  c.close();
  vi.advanceTimersByTime(60000);
  expect(FakeWS.all).toHaveLength(1);
  expect(c.state).toBe('closed');
  c.act('x', 1);
  expect(errs).not.toHaveBeenCalled();
});

test('abonné tardif reçoit la dernière vue; unsubscribe fonctionne', () => {
  const c = mk();
  last().open();
  last().msg({ v: 1, type: 'view', view: { n: 1 } });
  const cb = vi.fn();
  const off = c.on('view', cb);
  expect(cb).toHaveBeenCalledWith({ n: 1 });
  off();
  last().msg({ v: 1, type: 'view', view: { n: 2 } });
  expect(cb).toHaveBeenCalledOnce();
});

test('message reçu après close() -> ignoré', () => {
  const c = mk();
  const cb = vi.fn();
  c.on('welcome', cb);
  c.on('view', cb);
  const sock = last();
  c.close();
  sock.msg(welcome);
  sock.msg({ v: 1, type: 'view', view: {} });
  expect(cb).not.toHaveBeenCalled();
  expect(c.state).toBe('closed');
});
