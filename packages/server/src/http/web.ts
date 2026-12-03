import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import { pipeline } from 'node:stream';
import { isSafeRelativePath } from '@webgames/sdk/manifest';
import { MIME } from './routes.js';

const SITE_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; frame-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

function fileIn(root: string, rel: string): { file: string; size: number } | undefined {
  const file = path.resolve(root, ...rel.split('/'));
  if (path.relative(root, file).startsWith('..')) return undefined;
  try {
    const st = fs.statSync(file);
    return st.isFile() ? { file, size: st.size } : undefined; // directories are never served
  } catch {
    return undefined;
  }
}

/** Serves the SPA from `webDir` (GET/HEAD). Returns false when nothing was sent (caller answers 404). */
export function serveWeb(req: http.IncomingMessage, res: http.ServerResponse, webDir: string): boolean {
  let rel: string;
  try {
    rel = decodeURIComponent((req.url ?? '/').split('?')[0] ?? '/').slice(1);
  } catch {
    return false;
  }
  if (rel !== '' && !isSafeRelativePath(rel)) return false; // traversal-looking: never fall back to index.html
  const root = path.resolve(webDir);
  let hit = rel === '' ? undefined : fileIn(root, rel);
  if (!hit) {
    if (rel.startsWith('assets/')) return false; // a missing hashed asset must not get HTML
    hit = fileIn(root, 'index.html');
    if (!hit) return false;
  }
  const isIndex = path.basename(hit.file) === 'index.html' && path.dirname(hit.file) === root;
  const mime = MIME[path.extname(hit.file).toLowerCase()];
  if (!mime) return false;
  const cache = isIndex
    ? 'no-cache'
    : path.relative(root, hit.file).split(path.sep)[0] === 'assets'
      ? 'public, max-age=31536000, immutable'
      : 'public, max-age=3600';
  res.writeHead(200, { 'content-type': mime, 'content-length': hit.size, 'cache-control': cache, 'content-security-policy': SITE_CSP });
  if (req.method === 'HEAD') res.end();
  else pipeline(fs.createReadStream(hit.file), res, () => undefined);
  return true;
}
