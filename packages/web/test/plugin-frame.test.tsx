// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { GameConnection } from '../src/connection';
import { PluginFrame } from '../src/plugin-frame';
import { setThemePreference } from '../src/theme';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Cb = (p: never) => void;
function fakeConn() {
  const subs: Record<string, Set<Cb>> = {};
  const acts: [string, unknown][] = [];
  let last: unknown;
  const conn = {
    state: 'open',
    on(ev: string, cb: Cb) {
      (subs[ev] ??= new Set()).add(cb);
      if (ev === 'view' && last !== undefined) cb(last as never);
      return () => void subs[ev]!.delete(cb);
    },
    act: (n: string, p: unknown) => void acts.push([n, p]),
    start() {},
    close() {},
  } as unknown as GameConnection;
  const emit = (ev: string, p: unknown) => {
    if (ev === 'view') last = p;
    subs[ev]?.forEach((cb) => cb(p as never));
  };
  return { conn, emit, acts, subs };
}

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as never;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

const P1 = [{ id: '0', name: 'Alex' }];
const frame = (conn: GameConnection, players = P1, version = '1.0.0') => (
  <PluginFrame pluginId="p" version={version} entry="index.html" me="s1" players={players} connection={conn} />
);
function mount(conn: GameConnection) {
  act(() => root.render(frame(conn)));
  const iframe = host.querySelector('iframe')!;
  const post = vi.spyOn(iframe.contentWindow!, 'postMessage').mockImplementation(() => {});
  const send = (data: unknown, source: unknown = iframe.contentWindow) =>
    act(() => void window.dispatchEvent(new MessageEvent('message', { data, source: source as Window })));
  return { iframe, post, send };
}
const sent = (post: { mock: { calls: unknown[][] } }) => post.mock.calls.map((c) => c[0] as { type: string });

test('sandbox exact, src, pas de allow', () => {
  const { iframe } = mount(fakeConn().conn);
  expect(iframe.getAttribute('sandbox')).toBe('allow-scripts');
  expect(iframe.getAttribute('src')).toBe('/plugins/p/1.0.0/index.html');
  expect(iframe.hasAttribute('allow')).toBe(false);
});

test('ready -> init puis dernière vue ; vues avant ready non postées', () => {
  const { conn, emit } = fakeConn();
  const { post, send } = mount(conn);
  act(() => emit('view', { seq: 1 }));
  expect(post).not.toHaveBeenCalled();
  send({ wg: 1, type: 'ready' });
  expect(sent(post).map((m) => m.type)).toEqual(['init', 'view']);
  expect(post.mock.calls[0]![0]).toMatchObject({ me: 's1', theme: 'light' });
  expect(post.mock.calls[0]![1]).toBe('*');
  act(() => emit('view', { seq: 2 }));
  expect(sent(post).map((m) => m.type)).toEqual(['init', 'view', 'view']);
  send({ wg: 1, type: 'ready' });
  expect(sent(post).map((m) => m.type)).toEqual(['init', 'view', 'view', 'init', 'view']);
});

test('erreurs : seules ACTION_REJECTED et OFFLINE, avec detail', () => {
  const { conn, emit } = fakeConn();
  const { post, send } = mount(conn);
  send({ wg: 1, type: 'ready' });
  post.mockClear();
  act(() => emit('error', { code: 'INTERNAL', message: 'x' }));
  expect(post).not.toHaveBeenCalled();
  act(() => emit('error', { code: 'ACTION_REJECTED', message: 'm', detail: { a: 1 } }));
  expect(post.mock.calls[0]![0]).toEqual({ wg: 1, type: 'error', code: 'ACTION_REJECTED', message: 'm', detail: { a: 1 } });
  act(() => emit('error', { code: 'OFFLINE', message: 'o' }));
  expect(post).toHaveBeenCalledTimes(2);
});

test('act valide relayé ; invalide ou autre source ignoré', () => {
  const { conn, acts } = fakeConn();
  const { send } = mount(conn);
  send({ wg: 1, type: 'act', name: 'play', payload: { c: 1 } });
  send({ wg: 1, type: 'act', name: 'play', payload: 1 }, window);
  send({ type: 'act', name: 'play' });
  send({ wg: 1, type: 'act', name: 'x'.repeat(65) });
  expect(acts).toEqual([['play', { c: 1 }]]);
});

test('débit : 20 actes par fenêtre de 1 s', () => {
  const { conn, acts } = fakeConn();
  const { send } = mount(conn);
  let now = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  for (let i = 0; i < 30; i++) send({ wg: 1, type: 'act', name: 'a', payload: i });
  expect(acts).toHaveLength(20);
  now += 1001;
  send({ wg: 1, type: 'act', name: 'a', payload: 99 });
  expect(acts).toHaveLength(21);
});

test('changement de thème -> message theme', () => {
  const { conn } = fakeConn();
  const { post, send } = mount(conn);
  send({ wg: 1, type: 'ready' });
  post.mockClear();
  act(() => setThemePreference('dark'));
  expect(post.mock.calls[0]![0]).toEqual({ wg: 1, type: 'theme', theme: 'dark' });
});

test('démontage : écouteurs retirés', () => {
  const { conn, acts, subs } = fakeConn();
  const { send } = mount(conn);
  act(() => root.unmount());
  send({ wg: 1, type: 'act', name: 'a' });
  expect(acts).toHaveLength(0);
  expect(subs.view!.size).toBe(0);
  root = createRoot(host);
});

test('remount si la version change', () => {
  const { conn } = fakeConn();
  const { iframe } = mount(conn);
  act(() => root.render(frame(conn, P1, '2.0.0')));
  expect(host.querySelector('iframe')).not.toBe(iframe);
});

test('init contient players ; changement après ready -> nouvel init, sans remount', () => {
  const { conn } = fakeConn();
  const { iframe, post, send } = mount(conn);
  send({ wg: 1, type: 'ready' });
  expect(post.mock.calls[0]![0]).toMatchObject({ type: 'init', players: P1 });
  const p2 = [...P1, { id: '1', name: 'Sacha' }];
  act(() => root.render(frame(conn, p2)));
  expect(host.querySelector('iframe')).toBe(iframe);
  const last = post.mock.calls.at(-1)![0] as { type: string; players: unknown };
  expect(last).toMatchObject({ type: 'init', players: p2 });
  expect(post).toHaveBeenCalledTimes(2);
});

test('players change avant ready : pas de message', () => {
  const { conn } = fakeConn();
  const { post } = mount(conn);
  act(() => root.render(frame(conn, [])));
  expect(post).not.toHaveBeenCalled();
});
