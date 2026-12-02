import semver from 'semver';
import { z } from 'zod';
import { ENGINE_API_VERSION } from '@webgames/engine';

// Security boundary: paths must stay inside the plugin folder.
const SEGMENT = /^[A-Za-z0-9._-]+$/;
export function isSafeRelativePath(p: string): boolean {
  // Segment regex also rejects `\`, `%`, `:`, NUL/control chars, spaces; empty segments fail via `+`.
  return !!p && !p.startsWith('/') && p.split('/').every((s) => s !== '.' && s !== '..' && SEGMENT.test(s));
}
const safePath = (exts: string[]) => z.string().superRefine((p, ctx) => {
  const bad = (m: string) => ctx.addIssue({ code: 'custom', message: m });
  if (!isSafeRelativePath(p)) {
    return bad('must be a relative POSIX path inside the plugin (no "..", ".", empty segments, "\\", "%", drive letters)');
  }
  if (!exts.some((e) => p.endsWith(e))) bad(`must end with ${exts.join(' or ')}`);
});

const port = z.number().int();
export const manifestSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9-]{1,40}$/, 'must match /^[a-z0-9-]{1,40}$/'),
  name: z.string().min(1).max(60),
  version: z.string().refine((v) => semver.valid(v) === v, 'must be an exact semver version'),
  engineApi: z.string().refine((r) => semver.validRange(r) !== null, 'must be a valid semver range'),
  players: z.strictObject({ min: port.min(1).max(100), max: port.min(1).max(100) })
    .refine((p) => p.min <= p.max, 'min must be <= max'),
  durationMinutes: port.min(1).max(600),
  description: z.string().max(500),
  tags: z.array(z.string().min(1).max(20).regex(/^[a-z0-9-]+$/)).max(10),
  entry: z.strictObject({ rules: safePath(['.js']), ui: safePath(['.html']) }),
  thumbnail: safePath(['.svg', '.png', '.webp']),
});

export type Manifest = z.infer<typeof manifestSchema>;

export function parseManifest(json: unknown): { ok: true; manifest: Manifest } | { ok: false; errors: string[] } {
  const r = manifestSchema.safeParse(json);
  if (r.success) return { ok: true, manifest: r.data };
  return { ok: false, errors: r.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`) };
}

export function isEngineCompatible(range: string, engineVersion: string = ENGINE_API_VERSION): boolean {
  try { return semver.satisfies(engineVersion, range); } catch { return false; }
}
