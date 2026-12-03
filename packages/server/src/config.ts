import fs from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

export interface ServerConfig {
  port: number;
  host: string;
  dataDir: string;
  adminToken: string;
  allowedOrigins: string[];
  purgeAfterDays: number;
  /** Built web site (SPA); null = API only. */
  webDir: string | null;
  /** Behind a trusted reverse proxy: the client IP is the last X-Forwarded-For entry. */
  trustProxy: boolean;
  /** Read-only folder of game zips installed at startup; null = none. */
  bundledPluginsDir: string | null;
}

export class ConfigError extends Error {}

const origin = z.string().transform((s, ctx) => {
  try {
    const u = new URL(s);
    if ((u.protocol === 'http:' || u.protocol === 'https:') && (u.pathname === '/' || u.pathname === '') && !u.search && !u.hash) {
      return u.origin;
    }
  } catch {
    // fall through
  }
  ctx.addIssue({ code: 'custom', message: 'invalid origin (expected http(s)://host[:port])' });
  return z.NEVER;
});

const int = (min: number, max: number) => z.string().regex(/^\d+$/, 'must be an integer').transform(Number).pipe(z.number().int().min(min).max(max));

const schema = z.object({
  PORT: int(0, 65535).default(3000),
  HOST: z.string().min(1).default('0.0.0.0'),
  DATA_DIR: z.string().min(1).default('./data'),
  ADMIN_TOKEN: z.string({ error: 'required' }).min(32, 'must be at least 32 characters'),
  ALLOWED_ORIGINS: z
    .string({ error: 'required' })
    .transform((s) => s.split(',').map((x) => x.trim()).filter(Boolean))
    .pipe(z.array(origin).min(1, 'at least one origin required')),
  PURGE_AFTER_DAYS: int(1, Number.MAX_SAFE_INTEGER).default(7),
  WEB_DIR: z.string().min(1).optional(),
  TRUST_PROXY: z.enum(['1', 'true', '0', 'false']).default('0'),
  BUNDLED_PLUGINS_DIR: z.string().min(1).optional(),
});

// packages/server/{src,dist} -> packages/web/dist
const DEFAULT_WEB_DIR = fileURLToPath(new URL('../../web/dist', import.meta.url));

export function loadConfig(env: Record<string, string | undefined>): ServerConfig {
  const r = schema.safeParse(env);
  if (!r.success) {
    // messages only: never echo input values (ADMIN_TOKEN)
    throw new ConfigError(r.error.issues.map((i) => `${i.path.join('.') || 'config'}: ${i.message}`).join('; '));
  }
  const d = r.data;
  return Object.freeze({
    port: d.PORT,
    host: d.HOST,
    dataDir: resolve(d.DATA_DIR),
    adminToken: d.ADMIN_TOKEN,
    allowedOrigins: d.ALLOWED_ORIGINS,
    purgeAfterDays: d.PURGE_AFTER_DAYS,
    trustProxy: d.TRUST_PROXY === '1' || d.TRUST_PROXY === 'true',
    bundledPluginsDir: d.BUNDLED_PLUGINS_DIR ? resolve(d.BUNDLED_PLUGINS_DIR) : null,
    webDir: ((w) => (fs.existsSync(w) ? w : null))(d.WEB_DIR ? resolve(d.WEB_DIR) : DEFAULT_WEB_DIR),
  });
}
