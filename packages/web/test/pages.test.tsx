// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { LobbyInfo } from '@webgames/server';
import { api, ApiError } from '../src/api';
import { App } from '../src/app';
import { openConnection, type GameConnection } from '../src/connection';
import { loadSession, saveSession } from '../src/session';

vi.mock('../src/api', async (orig) => ({
  ...(await orig<typeof import('../src/api')>()),
  api: { catalog: vi.fn(), createRoom: vi.fn(), joinRoom: vi.fn(), lobby: vi.fn() },
}));
vi.mock('../src/connection', () => ({ openConnection: vi.fn() }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Cb = (p: never) => void;
function fakeConn() {
  const subs: Record<string, Set<Cb>> = {};
  const c = {
    state: 'connecting',
    on(ev: string, cb: Cb) {
      (subs[ev] ??= new Set()).add(cb);
      return () => void subs[ev]!.delete(cb);
    },
    start: vi.fn(),
    act: vi.fn(),
    close: vi.fn(),
  };
  const emit = (ev: string, p: unknown) => act(() => subs[ev]?.forEach((cb) => cb(p as never)));
  return { conn: c as unknown as GameConnection & typeof c, emit };
}

const CODE = 'K7MQ2P9X';
const lobbyInfo = (players: LobbyInfo['players'], status: LobbyInfo['status'] = 'lobby'): LobbyInfo => ({
  code: CODE,
  plugin: { id: 'morpion', version: '1.0.0', name: 'Morpion' },
  status,
  players,
  min: 2,
  max: 2,
});
const host = { seat: '0', name: 'Camille', isHost: true };
const guest = { seat: '1', name: 'Sacha', isHost: false };

let root: Root;
let el: HTMLDivElement;
let fc: ReturnType<typeof fakeConn>;
beforeEach(() => {
  localStorage.clear();
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as never;
  fc = fakeConn();
  vi.mocked(openConnection).mockReturnValue(fc.conn);
  vi.mocked(api.catalog).mockResolvedValue([
    { id: 'morpion', name: 'Morpion', version: '1.0.0', players: { min: 2, max: 2 }, durationMinutes: 5, thumbnailUrl: '/t.png' },
  ]);
  el = document.createElement('div');
  document.body.append(el);
  root = createRoot(el);
});
afterEach(() => {
  act(() => root.unmount());
  el.remove();
  vi.clearAllMocks();
});

async function render(path: string) {
  history.pushState(null, '', path);
  await act(async () => root.render(<App />));
}
function type(input: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const byLabel = (text: string) => {
  const label = [...el.querySelectorAll('label')].find((l) => l.textContent === text)!;
  return el.querySelector<HTMLInputElement>(`#${label.htmlFor}`)!;
};
const button = (text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
const click = (b: Element | undefined) => act(async () => void (b as HTMLElement).click());

test('catalogue : carte, création de salon -> session enregistrée + navigation', async () => {
  vi.mocked(api.createRoom).mockResolvedValue({ code: CODE, token: 'tok', seat: '0' });
  await render('/');
  expect(el.textContent).toContain('Morpion');
  expect(el.textContent).toContain('2 joueurs · 5 min');
  expect(el.querySelector('img')!.getAttribute('alt')).toBe('');
  await click(button('Créer un salon'));
  expect(el.querySelector('dialog')).not.toBeNull();
  type(byLabel('Ton pseudo'), '  Camille ');
  await click(button('Créer le salon'));
  expect(api.createRoom).toHaveBeenCalledWith('morpion', 'Camille');
  expect(loadSession(CODE)).toEqual({ token: 'tok', seat: '0' });
  expect(location.pathname).toBe(`/r/${CODE}`);
  expect(localStorage.getItem('wg:name')).toBe('Camille');
});

test('pseudo vide ou trop long refusé', async () => {
  await render('/');
  await click(button('Créer un salon'));
  type(byLabel('Ton pseudo'), '   ');
  await click(button('Créer le salon'));
  type(byLabel('Ton pseudo'), 'x'.repeat(25));
  await click(button('Créer le salon'));
  expect(api.createRoom).not.toHaveBeenCalled();
  expect(el.querySelector('[role="alert"]')!.textContent).toContain('24');
});

test('miniature en erreur -> bloc coloré', async () => {
  await render('/');
  act(() => void el.querySelector('img')!.dispatchEvent(new Event('error')));
  expect(el.querySelector('img')).toBeNull();
  expect(el.querySelector('.game-thumb')).not.toBeNull();
});

test('code « abcd 2345 » -> /r/ABCD2345', async () => {
  await render('/');
  type(byLabel('Rejoindre avec un code'), 'abcd 2345');
  expect(el.querySelector('.code-tiles')!.textContent).toBe('ABCD2345');
  await click(button('Rejoindre'));
  expect(location.pathname).toBe('/r/ABCD2345');
});

test('catalogue vide', async () => {
  vi.mocked(api.catalog).mockResolvedValue([]);
  await render('/');
  expect(el.textContent).toContain("Aucun jeu installé pour l'instant.");
});

test('salon sans session -> formulaire -> join -> connexion avec le jeton', async () => {
  vi.mocked(api.joinRoom).mockResolvedValue({ token: 'tj', seat: '1' });
  await render(`/r/${CODE}`);
  expect(openConnection).not.toHaveBeenCalled();
  type(byLabel('Ton pseudo'), 'Sacha');
  await click(button('Rejoindre le salon'));
  expect(api.joinRoom).toHaveBeenCalledWith(CODE, 'Sacha');
  expect(loadSession(CODE)).toEqual({ token: 'tj', seat: '1' });
  expect(openConnection).toHaveBeenCalledWith('tj');
});

test('erreur de join : message du serveur affiché', async () => {
  vi.mocked(api.joinRoom).mockRejectedValue(new ApiError(409, 'ROOM_FULL', 'Le salon est complet.'));
  await render(`/r/${CODE}`);
  type(byLabel('Ton pseudo'), 'Sacha');
  await click(button('Rejoindre le salon'));
  expect(el.querySelector('[role="alert"]')!.textContent).toBe('Le salon est complet.');
  vi.mocked(api.joinRoom).mockRejectedValue(new ApiError(0, 'NETWORK', 'x'));
  await click(button('Rejoindre le salon'));
  expect(el.querySelector('[role="alert"]')!.textContent).toMatch(/serveur/);
});

test('hôte : « Lancer la partie » désactivé à 1 joueur, actif à 2', async () => {
  saveSession(CODE, { token: 't0', seat: '0' });
  await render(`/r/${CODE}`);
  expect(openConnection).toHaveBeenCalledTimes(1);
  fc.emit('lobby', lobbyInfo([host]));
  expect(el.querySelector('.code-tiles')!.textContent).toBe(CODE);
  expect(button('Lancer la partie')!.disabled).toBe(true);
  fc.emit('lobby', lobbyInfo([host, guest]));
  expect(el.textContent).toMatch(/hôte/i);
  expect(button('Lancer la partie')!.disabled).toBe(false);
  await click(button('Lancer la partie'));
  expect(fc.conn.start).toHaveBeenCalled();
  expect(openConnection).toHaveBeenCalledTimes(1);
});

test('non-hôte : pas de bouton, attente de l’hôte', async () => {
  saveSession(CODE, { token: 't1', seat: '1' });
  await render(`/r/${CODE}`);
  fc.emit('lobby', lobbyInfo([host, guest]));
  expect(button('Lancer la partie')).toBeUndefined();
  expect(el.textContent).toContain("En attente de l'hôte…");
});

test('copier le lien', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  saveSession(CODE, { token: 't0', seat: '0' });
  await render(`/r/${CODE}`);
  fc.emit('lobby', lobbyInfo([host]));
  await click(button('Copier le lien'));
  expect(writeText).toHaveBeenCalledWith(`${location.origin}/r/${CODE}`);
  expect(el.textContent).toContain('Lien copié');
});

test('statut playing -> iframe du jeu', async () => {
  saveSession(CODE, { token: 't0', seat: '0' });
  await render(`/r/${CODE}`);
  fc.emit('lobby', lobbyInfo([host, guest], 'playing'));
  const iframe = el.querySelector('iframe')!;
  expect(iframe.getAttribute('src')).toBe('/plugins/morpion/1.0.0/client/index.html');
  expect(el.textContent).toContain('Morpion');
});

test('4401 -> session effacée, formulaire réaffiché, toast', async () => {
  saveSession(CODE, { token: 'old', seat: '0' });
  await render(`/r/${CODE}`);
  fc.emit('error', { code: 'AUTH_REJECTED', message: 'Session expirée ou invalide' });
  fc.emit('closed', { code: 4401, reason: '' });
  expect(loadSession(CODE)).toBeNull();
  expect(fc.conn.close).toHaveBeenCalled();
  expect(byLabel('Ton pseudo')).not.toBeNull();
  expect(el.textContent).toContain('Ta session a expiré, rejoins le salon.');
});

test('reconnecting -> bandeau', async () => {
  saveSession(CODE, { token: 't0', seat: '0' });
  await render(`/r/${CODE}`);
  fc.emit('lobby', lobbyInfo([host]));
  fc.emit('state', 'reconnecting');
  const banner = [...el.querySelectorAll('[role="status"]')].find((n) => n.textContent === 'Reconnexion…');
  expect(banner).toBeDefined();
  fc.emit('state', 'open');
  expect(el.textContent).not.toContain('Reconnexion…');
});

test('erreur serveur -> toast', async () => {
  saveSession(CODE, { token: 't0', seat: '0' });
  await render(`/r/${CODE}`);
  fc.emit('error', { code: 'NOT_ENOUGH_PLAYERS', message: 'Pas assez de joueurs.' });
  expect(el.querySelector('.wg-toast')!.textContent).toBe('Pas assez de joueurs.');
});

test('OFFLINE pendant la partie -> pas de toast (relayé au jeu)', async () => {
  saveSession(CODE, { token: 't0', seat: '0' });
  await render(`/r/${CODE}`);
  fc.emit('lobby', lobbyInfo([host, guest], 'playing'));
  fc.emit('error', { code: 'OFFLINE', message: 'Hors ligne' });
  expect(el.querySelector('.wg-toast')).toBeNull();
});

test('bascule de thème : système -> clair -> sombre', async () => {
  await render('/');
  const b = el.querySelector<HTMLButtonElement>('button[aria-label^="Changer de thème"]')!;
  expect(b.getAttribute('aria-label')).toContain('système');
  await click(b);
  expect(document.documentElement.dataset.theme).toBe('light');
  expect(b.getAttribute('aria-label')).toContain('clair');
  await click(b);
  expect(document.documentElement.dataset.theme).toBe('dark');
  await click(b);
  expect(document.documentElement.dataset.theme).toBeUndefined();
});

test('catalogue en échec ou illisible -> message + Réessayer', async () => {
  vi.mocked(api.catalog).mockRejectedValueOnce(new ApiError(0, 'NETWORK', 'x'));
  await render('/');
  expect(el.querySelector('[role="alert"]')!.textContent).toMatch(/serveur/);
  vi.mocked(api.catalog).mockResolvedValueOnce({ oops: true } as never);
  await click(button('Réessayer'));
  expect(el.querySelector('[role="alert"]')!.textContent).toContain('illisible');
  await click(button('Réessayer'));
  expect(el.querySelector('[role="alert"]')).toBeNull();
  expect(el.textContent).toContain('Morpion');
});

test('Annuler ferme le dialogue via close()', async () => {
  const original = HTMLDialogElement.prototype.close;
  const close = vi.fn();
  HTMLDialogElement.prototype.close = close;
  try {
    await render('/');
    await click(button('Créer un salon'));
    await click(button('Annuler'));
    expect(close).toHaveBeenCalled();
    expect(el.querySelector('dialog')).toBeNull();
  } finally {
    HTMLDialogElement.prototype.close = original;
  }
});

test('stockage en panne : le formulaire ne reste pas bloqué', async () => {
  vi.mocked(api.createRoom).mockRejectedValue(new ApiError(404, 'NO_SUCH_PLUGIN', 'Jeu introuvable.'));
  const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('QuotaExceeded');
  });
  await render('/');
  await click(button('Créer un salon'));
  type(byLabel('Ton pseudo'), 'Camille');
  await click(button('Créer le salon'));
  set.mockRestore();
  expect(el.querySelector('[role="alert"]')!.textContent).toBe('Jeu introuvable.');
  expect(button('Créer le salon')!.disabled).toBe(false);
});

test('repli du presse-papiers : lien sélectionné une seule fois', async () => {
  Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
  const select = vi.spyOn(HTMLInputElement.prototype, 'select');
  saveSession(CODE, { token: 't0', seat: '0' });
  await render(`/r/${CODE}`);
  fc.emit('lobby', lobbyInfo([host]));
  await click(button('Copier le lien'));
  expect(el.querySelector<HTMLInputElement>('.lobby__link')!.value).toBe(`${location.origin}/r/${CODE}`);
  fc.emit('lobby', lobbyInfo([host, guest]));
  expect(select).toHaveBeenCalledTimes(1);
});

test('barre de partie : Quitter ramène au catalogue', async () => {
  saveSession(CODE, { token: 't0', seat: '0' });
  await render(`/r/${CODE}`);
  fc.emit('lobby', lobbyInfo([host, guest], 'playing'));
  const quit = [...el.querySelectorAll('a')].find((a) => a.textContent === 'Quitter')!;
  await click(quit);
  expect(location.pathname).toBe('/');
  expect(el.querySelector('iframe')).toBeNull();
});
