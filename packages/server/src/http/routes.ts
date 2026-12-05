import { createHash, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import { pipeline } from 'node:stream';
import { isSafeRelativePath } from '@webgames/sdk/manifest';
import { ZIP_LIMITS } from '@webgames/sdk/plugin-zip';
import { z } from 'zod';
import type { ServerConfig } from '../config.js';
import { LIMITS } from '../limits.js';
import type { PluginRegistry } from '../plugins/registry.js';
import type { RoomService } from '../rooms/rooms.js';

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export interface HttpDeps {
  config: ServerConfig;
  registry: PluginRegistry;
  rooms: RoomService;
}
/** A handler returns a JSON reply, or writes `res` itself (static files) and returns undefined. */
export type Reply = { status: number; body: unknown } | undefined;
export interface Ctx {
  req: http.IncomingMessage;
  res: http.ServerResponse;
  params: string[];
}
export interface Route {
  method: string;
  pattern: RegExp;
  handler: (ctx: Ctx) => Promise<Reply> | Reply;
}

// --- body reading -----------------------------------------------------------------------------

async function readBody(req: http.IncomingMessage, max: number, types: string[]): Promise<Buffer> {
  const ct = (req.headers['content-type'] ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  if (!types.includes(ct)) throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'type de contenu non supporté');
  const declared = req.headers['content-length'];
  if (declared !== undefined && Number(declared) > max) throw new HttpError(413, 'PAYLOAD_TOO_LARGE', 'corps trop volumineux');
  const chunks: Buffer[] = [];
  let n = 0;
  for await (const c of req) {
    n += (c as Buffer).length;
    if (n > max) throw new HttpError(413, 'PAYLOAD_TOO_LARGE', 'corps trop volumineux');
    chunks.push(c as Buffer);
  }
  return Buffer.concat(chunks);
}

async function readJson<T>(req: http.IncomingMessage, schema: z.ZodType<T>): Promise<T> {
  const raw = await readBody(req, LIMITS.httpJsonMax, ['application/json']);
  let data: unknown;
  try {
    data = JSON.parse(raw.toString('utf8'));
  } catch {
    throw new HttpError(400, 'BAD_REQUEST', 'JSON invalide');
  }
  const r = schema.safeParse(data);
  if (!r.success) throw new HttpError(400, 'BAD_REQUEST', 'requête invalide');
  return r.data;
}

// --- admin auth -------------------------------------------------------------------------------

const sha = (s: string) => createHash('sha256').update(s).digest();
const WINDOW_MS = 60_000;

function createAdminGuard(config: ServerConfig, now: () => number = Date.now) {
  const expected = sha(config.adminToken);
  // keyed on the socket address; with trustProxy, on the last X-Forwarded-For entry (the one the trusted proxy appended)
  const failures = new Map<string, { count: number; resetAt: number }>();
  return (req: http.IncomingMessage) => {
    const xff = config.trustProxy ? [req.headers['x-forwarded-for']].flat().join(',').split(',').map((x) => x.trim()).filter(Boolean).pop() : undefined;
    const ip = (xff ?? req.socket.remoteAddress ?? 'unknown').slice(0, 64);
    const t = now();
    for (const [k, v] of failures) if (v.resetAt <= t) failures.delete(k);
    const f = failures.get(ip);
    if (f && f.count >= LIMITS.adminFailuresPerMin) throw new HttpError(429, 'TOO_MANY_REQUESTS', 'trop de tentatives');
    const m = /^Bearer (.+)$/.exec(req.headers.authorization ?? '');
    if (m?.[1] !== undefined && timingSafeEqual(sha(m[1]), expected)) return;
    if (f) f.count++;
    else failures.set(ip, { count: 1, resetAt: t + WINDOW_MS });
    throw new HttpError(401, 'UNAUTHORIZED', 'authentification requise');
  };
}

// --- static plugin files ----------------------------------------------------------------------

export const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};
const PLUGIN_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; frame-ancestors 'self'; sandbox allow-scripts; base-uri 'none'; form-action 'none'";
const notFound = () => new HttpError(404, 'NOT_FOUND', 'introuvable');

function decode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    throw notFound();
  }
}

async function servePluginFile({ res, params }: Ctx, registry: PluginRegistry): Promise<undefined> {
  const [id, version, rest] = params.map(decode);
  const rec = id && version ? registry.get(id, version) : undefined; // any status: disabled versions keep serving pinned games
  if (!rec || !rest || !isSafeRelativePath(rest)) throw notFound();
  const { ui } = rec.manifest.entry;
  const dir = path.posix.dirname(ui);
  const allowed = rest === rec.manifest.thumbnail || rest === ui || (dir !== '.' && rest.startsWith(`${dir}/`));
  if (!allowed) throw notFound();
  const base = path.resolve(registry.pluginDir(rec.id, rec.version));
  const file = path.resolve(base, ...rest.split('/'));
  if (path.relative(base, file).startsWith('..')) throw notFound();
  const mime = MIME[path.extname(file).toLowerCase()];
  const st = mime ? await fs.promises.stat(file).catch(() => undefined) : undefined;
  if (!mime || !st?.isFile()) throw notFound();
  res.writeHead(200, {
    'content-type': mime,
    'content-length': st.size,
    'cache-control': 'public, max-age=31536000, immutable',
    'content-security-policy': PLUGIN_CSP,
    // sandboxed iframe (opaque origin): subresources are cross-origin, files are public and fetched without credentials
    'cross-origin-resource-policy': 'cross-origin',
    'access-control-allow-origin': '*',
  });
  pipeline(fs.createReadStream(file), res, () => undefined); // destroys the file stream if the client aborts
  return undefined;
}

// --- route table ------------------------------------------------------------------------------

const createBody = z.strictObject({ pluginId: z.string().max(100), name: z.string().max(200) });
const joinBody = z.strictObject({ name: z.string().max(200) });
const statusBody = z.strictObject({ status: z.enum(['active', 'disabled']) });

export function buildRoutes({ config, registry, rooms }: HttpDeps): Route[] {
  const requireAdmin = createAdminGuard(config);
  const code = (s: string | undefined) => decode(s ?? '').toUpperCase();
  return [
    { method: 'GET', pattern: /^\/api\/catalog$/, handler: () => ({ status: 200, body: registry.catalog() }) },
    {
      method: 'POST',
      pattern: /^\/api\/rooms$/,
      handler: async ({ req }) => {
        const b = await readJson(req, createBody);
        return { status: 201, body: await rooms.create(b.pluginId, b.name) };
      },
    },
    {
      method: 'POST',
      pattern: /^\/api\/rooms\/([^/]+)\/join$/,
      handler: async ({ req, params }) => {
        const b = await readJson(req, joinBody);
        return { status: 200, body: await rooms.join(code(params[0]), b.name) };
      },
    },
    { method: 'GET', pattern: /^\/api\/rooms\/([^/]+)$/, handler: ({ params }) => ({ status: 200, body: rooms.lobby(code(params[0])) }) },
    { method: 'GET', pattern: /^\/plugins\/([^/]+)\/([^/]+)\/(.+)$/, handler: (ctx) => servePluginFile(ctx, registry) },
    {
      method: 'POST',
      pattern: /^\/api\/admin\/plugins$/,
      handler: async ({ req }) => {
        requireAdmin(req);
        const zip = await readBody(req, ZIP_LIMITS.maxZipBytes, ['application/zip', 'application/octet-stream']);
        return { status: 201, body: await registry.install(zip, true) };
      },
    },
    {
      method: 'GET',
      pattern: /^\/api\/admin\/plugins$/,
      handler: ({ req }) => {
        requireAdmin(req);
        return { status: 200, body: registry.list() };
      },
    },
    {
      method: 'PATCH',
      pattern: /^\/api\/admin\/plugins\/([^/]+)\/([^/]+)$/,
      handler: async ({ req, params }) => {
        requireAdmin(req);
        const [id, version] = [decode(params[0] ?? ''), decode(params[1] ?? '')];
        const b = await readJson(req, statusBody);
        if (registry.get(id, version)?.status === 'removed' || !registry.get(id, version)) throw notFound();
        registry.setStatus(id, version, b.status);
        return { status: 200, body: { id, version, status: b.status } };
      },
    },
    {
      method: 'DELETE',
      pattern: /^\/api\/admin\/plugins\/([^/]+)\/([^/]+)$/,
      handler: async ({ req, params }) => {
        requireAdmin(req);
        const [id, version] = [decode(params[0] ?? ''), decode(params[1] ?? '')];
        const rec = registry.get(id, version);
        if (!rec || rec.status === 'removed') throw notFound();
        return { status: 200, body: { id, version, closedRooms: await registry.remove(id, version) } };
      },
    },
  ];
}
