import type { LobbyInfo, PluginRecord } from '@webgames/server';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public errors?: string[],
  ) {
    super(message);
  }
}

export interface CatalogEntry {
  id: string;
  name: string;
  version: string;
  description?: string;
  players: { min: number; max: number };
  durationMinutes?: number;
  tags?: string[];
  thumbnailUrl?: string; // /plugins/<id>/<version>/<thumbnail>, absent si le manifeste n'en a pas
}

async function call<T>(method: string, path: string, opts: { token?: string; json?: unknown; body?: Blob; type?: string } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  let body: BodyInit | undefined;
  if (opts.json !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(opts.json);
  } else if (opts.body) {
    headers['content-type'] = opts.type ?? 'application/octet-stream';
    body = opts.body;
  }
  let res: Response;
  try {
    res = await fetch(path, { method, headers, body });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Connexion au serveur impossible');
  }
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw new ApiError(res.status, 'INTERNAL', 'Réponse inattendue du serveur');
  }
  if (!res.ok) {
    const e = (data as { error?: { code?: string; message?: string; errors?: string[] } } | null)?.error;
    throw new ApiError(res.status, e?.code ?? 'INTERNAL', e?.message ?? 'Erreur du serveur', e?.errors);
  }
  return data as T;
}

const enc = encodeURIComponent;

export const api = {
  catalog: async (): Promise<CatalogEntry[]> => {
    const list = await call<unknown>('GET', '/api/catalog');
    if (!Array.isArray(list)) return list as CatalogEntry[]; // la page signale un catalogue invalide
    return (list as (Omit<CatalogEntry, 'thumbnailUrl'> & { thumbnail?: string })[]).map(({ thumbnail, ...m }) => ({
      ...m,
      thumbnailUrl: thumbnail ? `/plugins/${enc(m.id)}/${enc(m.version)}/${thumbnail}` : undefined,
    }));
  },
  createRoom: (pluginId: string, name: string) =>
    call<{ code: string; token: string; seat: string }>('POST', '/api/rooms', { json: { pluginId, name } }),
  joinRoom: (code: string, name: string) =>
    call<{ token: string; seat: string }>('POST', `/api/rooms/${enc(code)}/join`, { json: { name } }),
  lobby: (code: string) => call<LobbyInfo>('GET', `/api/rooms/${enc(code)}`),
  admin: {
    list: (token: string) => call<PluginRecord[]>('GET', '/api/admin/plugins', { token }),
    upload: (token: string, zip: Blob) =>
      call<PluginRecord>('POST', '/api/admin/plugins', { token, body: zip, type: 'application/zip' }),
    setStatus: async (token: string, id: string, version: string, status: 'active' | 'disabled'): Promise<void> => {
      await call('PATCH', `/api/admin/plugins/${enc(id)}/${enc(version)}`, { token, json: { status } });
    },
    remove: (token: string, id: string, version: string) =>
      call<{ closedRooms: number }>('DELETE', `/api/admin/plugins/${enc(id)}/${enc(version)}`, { token }),
  },
};
