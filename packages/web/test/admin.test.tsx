// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { PluginRecord } from '@webgames/server';
import { api, ApiError } from '../src/api';
import { App } from '../src/app';

vi.mock('../src/api', async (orig) => ({
  ...(await orig<typeof import('../src/api')>()),
  api: { admin: { list: vi.fn(), upload: vi.fn(), setStatus: vi.fn(), remove: vi.fn() } },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const rec = (id: string, version: string, status: 'active' | 'disabled' = 'active'): PluginRecord =>
  ({ id, version, status, manifest: { name: id.toUpperCase() }, sha256: 'abcd' + '0'.repeat(56) + 'wxyz', installedAt: Date.UTC(2026, 2, 4) }) as never;

let root: Root;
let el: HTMLDivElement;
beforeEach(() => {
  sessionStorage.clear();
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as never;
  vi.mocked(api.admin.list).mockResolvedValue([rec('morpion', '1.0.0'), rec('morpion', '1.1.0'), rec('dames', '1.0.0', 'disabled')]);
  el = document.createElement('div');
  document.body.append(el);
  root = createRoot(el);
});
afterEach(() => {
  act(() => root.unmount());
  el.remove();
  vi.resetAllMocks();
});

async function render() {
  history.pushState(null, '', '/admin');
  await act(async () => root.render(<App />));
}
function type(input: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const button = (text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
const click = (b: Element | undefined) => act(async () => void (b as HTMLElement).click());
async function login(token = 'sesame') {
  await render();
  type(el.querySelector<HTMLInputElement>('input[type="password"]')!, token);
  await click(button('Entrer'));
}
async function pick(file: File) {
  const input = el.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  await act(async () => void input.dispatchEvent(new Event('change', { bubbles: true })));
}

test('sans jeton : champ « Jeton admin »', async () => {
  await render();
  expect(el.textContent).toContain('Jeton admin');
  expect(api.admin.list).not.toHaveBeenCalled();
});

test('401 : jeton effacé + message', async () => {
  vi.mocked(api.admin.list).mockRejectedValue(new ApiError(401, 'UNAUTHORIZED', 'authentification requise'));
  await login();
  expect(sessionStorage.getItem('wg:admin')).toBeNull();
  expect(el.textContent).toContain('Jeton refusé');
  expect(el.querySelector('input[type="password"]')).not.toBeNull();
});

test('429 : message dédié', async () => {
  vi.mocked(api.admin.list).mockRejectedValue(new ApiError(429, 'TOO_MANY_REQUESTS', 'trop de tentatives'));
  await login();
  expect(el.textContent).toContain('Trop de tentatives, réessaie dans une minute');
});

test('tableau groupé, version récente d’abord, empreinte abrégée', async () => {
  await login();
  expect(sessionStorage.getItem('wg:admin')).toBe('sesame');
  expect(api.admin.list).toHaveBeenCalledWith('sesame');
  const rows = [...el.querySelectorAll('tbody tr')].map((r) => r.textContent);
  expect(rows[1]).toContain('1.1.0');
  expect(rows[2]).toContain('1.0.0');
  expect(rows[1]).toContain('abcd…wxyz');
  expect(rows[0]).toContain('Désactivé');
});

test('upload OK : liste rafraîchie + toast', async () => {
  await login();
  vi.mocked(api.admin.upload).mockResolvedValue(rec('morpion', '1.2.0'));
  await pick(new File(['x'], 'a.zip', { type: 'application/zip' }));
  expect(api.admin.upload).toHaveBeenCalled();
  expect(api.admin.list).toHaveBeenCalledTimes(2);
  expect(el.textContent).toContain('MORPION 1.2.0 installé');
});

test('zip de 11 Mo : refusé sans appel réseau', async () => {
  await login();
  const big = new File(['x'], 'big.zip');
  Object.defineProperty(big, 'size', { value: 11 * 1024 * 1024 });
  await pick(big);
  expect(api.admin.upload).not.toHaveBeenCalled();
  expect(el.textContent).toContain('Fichier trop lourd (10 Mo maximum)');
});

test('INVALID_ZIP : chaque erreur listée', async () => {
  await login();
  vi.mocked(api.admin.upload).mockRejectedValue(new ApiError(422, 'INVALID_ZIP', 'Zip invalide', ['manifest absent', 'index.html absent']));
  await pick(new File(['x'], 'a.zip'));
  expect(el.textContent).toContain('Zip invalide');
  expect([...el.querySelectorAll('.admin-errors li')].map((li) => li.textContent)).toEqual(['manifest absent', 'index.html absent']);
});

test('bascule de statut : setStatus avec la bonne version', async () => {
  await login();
  vi.mocked(api.admin.setStatus).mockResolvedValue();
  const boxes = el.querySelectorAll<HTMLInputElement>('tbody input[type="checkbox"]');
  await click(boxes[1]); // morpion 1.1.0, actif -> désactivé
  expect(api.admin.setStatus).toHaveBeenCalledWith('sesame', 'morpion', '1.1.0', 'disabled');
});

test('se déconnecter efface le jeton', async () => {
  await login();
  await click(button('Se déconnecter'));
  expect(sessionStorage.getItem('wg:admin')).toBeNull();
  expect(el.querySelector('input[type="password"]')).not.toBeNull();
});

test('échec 500 du chargement : carte d’erreur, pas de chargement infini', async () => {
  vi.mocked(api.admin.list).mockRejectedValue(new ApiError(500, 'INTERNAL', 'Erreur serveur'));
  await login();
  expect(el.querySelector('.admin-error')!.textContent).toContain('Erreur serveur');
  expect(el.textContent).not.toContain('Chargement…');
});

test('croix : confirmation, suppression de la ligne, annonce des parties fermées ; annuler ne fait rien', async () => {
  await login();
  const cross = () => el.querySelector<HTMLButtonElement>('button[aria-label="Supprimer DAMES 1.0.0"]');
  expect(cross()).not.toBeNull();
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  await click(cross()!);
  expect(api.admin.remove).not.toHaveBeenCalled();
  confirm.mockReturnValue(true);
  vi.mocked(api.admin.remove).mockResolvedValue({ closedRooms: 2 });
  await click(cross()!);
  expect(confirm).toHaveBeenLastCalledWith(expect.stringContaining('DAMES 1.0.0'));
  expect(api.admin.remove).toHaveBeenCalledWith('sesame', 'dames', '1.0.0');
  expect(cross()).toBeNull();
  expect(el.textContent).toContain('DAMES 1.0.0 supprimé · 2 parties en cours fermées');
  confirm.mockRestore();
});
