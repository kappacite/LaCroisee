// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { isFrameToHost, isHostToFrame } from '../src/bridge.js';
import { connect } from '../src/client.js';

function setup() {
  const win = new EventTarget() as unknown as Window & EventTarget;
  const doc = document.implementation.createHTMLDocument('x');
  Object.assign(win, { document: doc });
  const parent = { postMessage: vi.fn() };
  const send = (data: unknown, source: unknown = parent) =>
    win.dispatchEvent(Object.assign(new Event('message'), { data, source }));
  const client = connect({ win, parent: parent as unknown as Window });
  return { win, doc, parent, send, client };
}
const view = { state: 1 } as never;

describe('connect', () => {
  it('posts ready to parent', () => {
    const { parent } = setup();
    expect(parent.postMessage).toHaveBeenCalledWith({ wg: 1, type: 'ready' }, '*');
  });

  it('returns the same instance per window', () => {
    const { win, parent, client } = setup();
    expect(connect({ win, parent: parent as unknown as Window })).toBe(client);
  });

  it('delivers views and replays the last one', () => {
    const { send, client } = setup();
    const a = vi.fn();
    client.onView(a);
    send({ wg: 1, type: 'init', me: '1', theme: 'dark' });
    send({ wg: 1, type: 'view', view });
    expect(a).toHaveBeenCalledWith(view, '1');
    expect(client.me).toBe('1');
    const b = vi.fn();
    client.onView(b);
    expect(b).toHaveBeenCalledWith(view, '1');
  });

  it('delivers a view received before init to existing subscribers', () => {
    const { send, client } = setup();
    const a = vi.fn();
    client.onView(a);
    send({ wg: 1, type: 'view', view });
    expect(a).not.toHaveBeenCalled();
    send({ wg: 1, type: 'init', me: '1', theme: 'dark' });
    expect(a).toHaveBeenCalledTimes(1);
    expect(a).toHaveBeenCalledWith(view, '1');
  });

  it('ignores non-conforming messages', () => {
    const { send, client } = setup();
    const a = vi.fn();
    client.onView(a);
    send({ wg: 1, type: 'init', me: '1', theme: 'dark' });
    send({ wg: 1, type: 'view', view }, {});
    send({ type: 'view', view });
    send({ wg: 2, type: 'view', view });
    send({ wg: 1, type: 'nope' });
    expect(a).not.toHaveBeenCalled();
  });

  it('queues acts before init and flushes in order', () => {
    const { send, client, parent } = setup();
    client.act('a', { x: 1 });
    client.act('b');
    expect(parent.postMessage).toHaveBeenCalledTimes(1);
    send({ wg: 1, type: 'init', me: '0', theme: 'light' });
    expect(parent.postMessage.mock.calls.slice(1)).toEqual([
      [{ wg: 1, type: 'act', name: 'a', payload: { x: 1 } }, '*'],
      [{ wg: 1, type: 'act', name: 'b', payload: undefined }, '*'],
    ]);
    client.act('c');
    expect(parent.postMessage).toHaveBeenCalledTimes(4);
  });

  it('caps the queue at 100, dropping oldest', () => {
    const { send, client, parent } = setup();
    for (let i = 0; i < 105; i++) client.act(`n${i}`);
    send({ wg: 1, type: 'init', me: '0', theme: 'light' });
    const calls = parent.postMessage.mock.calls.slice(1);
    expect(calls).toHaveLength(100);
    expect(calls[0]![0].name).toBe('n5');
  });

  it('sets theme on init and theme messages', () => {
    const { send, doc } = setup();
    send({ wg: 1, type: 'init', me: '0', theme: 'dark' });
    expect(doc.documentElement.dataset.theme).toBe('dark');
    send({ wg: 1, type: 'theme', theme: 'light' });
    expect(doc.documentElement.dataset.theme).toBe('light');
  });

  it('exposes players and nameOf', () => {
    const { send, client } = setup();
    expect(client.players).toEqual([]);
    const players = [{ id: '0', name: 'Alex' }, { id: '1', name: 'Sacha' }];
    send({ wg: 1, type: 'init', me: '0', theme: 'light', players });
    expect(client.players).toEqual(players);
    expect(client.nameOf('1')).toBe('Sacha');
    expect(client.nameOf('7')).toBe('Joueur 8');
  });

  it('ignores init with a 25-char name; init without players still works', () => {
    const { send, client } = setup();
    send({ wg: 1, type: 'init', me: '0', theme: 'light', players: [{ id: '0', name: 'x'.repeat(25) }] });
    expect(client.me).toBeNull();
    send({ wg: 1, type: 'init', me: '0', theme: 'light' });
    expect(client.me).toBe('0');
    expect(client.players).toEqual([]);
  });

  it('delivers errors', () => {
    const { send, client } = setup();
    const e = vi.fn();
    client.onError(e);
    send({ wg: 1, type: 'error', code: 'c', message: 'm' });
    expect(e).toHaveBeenCalledWith({ code: 'c', message: 'm' });
  });

  it('surfaces detail.message as the message', () => {
    const { send, client } = setup();
    const e = vi.fn();
    client.onError(e);
    const detail = { code: 'INVALID_MOVE', message: 'Ce mot est sur la grille' };
    send({ wg: 1, type: 'error', code: 'ACTION_REJECTED', message: 'Action refusée.', detail });
    expect(e).toHaveBeenCalledWith({ code: 'ACTION_REJECTED', message: 'Ce mot est sur la grille', detail });
  });

  it('keeps the generic message for engine rejections', () => {
    const { send, client } = setup();
    const e = vi.fn();
    client.onError(e);
    const detail = { code: 'NOT_ACTIVE', message: 'player 0 is not active' };
    send({ wg: 1, type: 'error', code: 'ACTION_REJECTED', message: 'Action refusée.', detail });
    expect(e).toHaveBeenCalledWith({ code: 'ACTION_REJECTED', message: 'Action refusée.', detail });
  });
});

describe('guards', () => {
  it('isFrameToHost', () => {
    expect(isFrameToHost({ wg: 1, type: 'ready' })).toBe(true);
    expect(isFrameToHost({ wg: 1, type: 'act', name: 'x', payload: null })).toBe(true);
    for (const name of ['', 'a'.repeat(65), 5])
      expect(isFrameToHost({ wg: 1, type: 'act', name, payload: 1 })).toBe(false);
    expect(isFrameToHost({ wg: 2, type: 'ready' })).toBe(false);
    expect(isFrameToHost([])).toBe(false);
    expect(isFrameToHost(null)).toBe(false);
  });
  it('isHostToFrame', () => {
    expect(isHostToFrame({ wg: 1, type: 'init', me: '0', theme: 'x' })).toBe(false);
    expect(isHostToFrame({ wg: 1, type: 'view', view: null })).toBe(false);
    expect(isHostToFrame({ wg: 1, type: 'error', code: 1, message: 'm' })).toBe(false);
    expect(isHostToFrame([])).toBe(false);
  });
});
