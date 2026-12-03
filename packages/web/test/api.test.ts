import { afterEach, expect, test, vi } from 'vitest';
import { api, ApiError } from '../src/api';

const stub = (res: Response) => {
  const f = vi.fn().mockResolvedValue(res);
  vi.stubGlobal('fetch', f);
  return f;
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
afterEach(() => vi.unstubAllGlobals());

test('201 → données', async () => {
  const f = stub(json(201, { code: 'ABCD2345', token: 't', seat: 's1' }));
  expect(await api.createRoom('p', 'Zoé')).toEqual({ code: 'ABCD2345', token: 't', seat: 's1' });
  expect(f.mock.calls[0]?.[0]).toBe('/api/rooms');
});

test('404 { error } → ApiError avec code', async () => {
  stub(json(404, { error: { code: 'NOT_FOUND', message: 'Introuvable', errors: ['a'] } }));
  const e = await api.lobby('X').catch((x: unknown) => x);
  expect(e).toBeInstanceOf(ApiError);
  expect(e).toMatchObject({ status: 404, code: 'NOT_FOUND', errors: ['a'] });
});

test('catalogue : thumbnailUrl construit depuis le manifeste', async () => {
  stub(json(200, [
    { id: 'tictactoe', name: 'Morpion', version: '1.0.0', players: { min: 2, max: 2 }, thumbnail: 'thumbnail.svg' },
    { id: 'sans', name: 'Sans', version: '2.0.0', players: { min: 2, max: 4 } },
  ]));
  const [a, b] = await api.catalog();
  expect(a?.thumbnailUrl).toBe('/plugins/tictactoe/1.0.0/thumbnail.svg');
  expect(b?.thumbnailUrl).toBeUndefined();
});

test('réponse non-JSON → INTERNAL', async () => {
  stub(new Response('<html>', { status: 502 }));
  await expect(api.catalog()).rejects.toMatchObject({ code: 'INTERNAL', status: 502 });
});

test('upload : content-type zip et Bearer', async () => {
  const f = stub(json(201, { id: 'p' }));
  const zip = new Blob(['x']);
  await api.admin.upload('tok', zip);
  const init = f.mock.calls[0]?.[1] as RequestInit;
  expect(init.headers).toMatchObject({ 'content-type': 'application/zip', authorization: 'Bearer tok' });
  expect(init.body).toBe(zip);
});

test('échec réseau → NETWORK', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fail')));
  await expect(api.catalog()).rejects.toMatchObject({ status: 0, code: 'NETWORK' });
});
