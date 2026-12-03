import http from 'node:http';
import { InstallError } from '../plugins/installer.js';
import { ROOM_MESSAGES } from '../rooms/messages.js';
import { RoomError, type RoomErrorCode } from '../rooms/rooms.js';
import { serveWeb } from './web.js';
import { buildRoutes, HttpError, type HttpDeps } from './routes.js';

const ROOM_STATUS: Record<RoomErrorCode, number> = {
  INVALID_NAME: 400,
  BAD_TOKEN: 401,
  NOT_HOST: 403,
  NO_SUCH_PLUGIN: 404,
  NO_SUCH_ROOM: 404,
  ROOM_FULL: 409,
  ALREADY_STARTED: 409,
  NOT_ENOUGH_PLAYERS: 409,
  NOT_STARTED: 409,
  ACTION_REJECTED: 409,
  RULES_UNAVAILABLE: 503,
};
const INSTALL_STATUS: Record<InstallError['code'], number> = {
  ALREADY_INSTALLED: 409,
  INCOMPATIBLE_ENGINE: 422,
  INVALID_ZIP: 422,
  RULES_FAILED: 422,
};

/** The one place where errors become HTTP responses. Unknown errors never leak their message. */
function toHttpError(e: unknown, log: (m: string, d?: unknown) => void): HttpError {
  if (e instanceof HttpError) return e;
  if (e instanceof RoomError) return new HttpError(ROOM_STATUS[e.code], e.code, ROOM_MESSAGES[e.code]);
  if (e instanceof InstallError) return new HttpError(INSTALL_STATUS[e.code], e.code, e.message, { errors: e.errors });
  log('http: erreur interne', e);
  return new HttpError(500, 'INTERNAL', 'erreur interne');
}

export function createHttpServer(deps: HttpDeps & { log?: (msg: string, detail?: unknown) => void }): http.Server {
  const log = deps.log ?? ((m, d) => console.error(m, d));
  const routes = buildRoutes(deps);

  return http.createServer((req, res) => {
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'no-referrer');
    const send = (status: number, body: unknown) => {
      if (res.headersSent) return res.destroy();
      const data = Buffer.from(JSON.stringify(body));
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': data.length });
      res.end(data);
    };
    void (async () => {
      try {
        const p = (req.url ?? '/').split('?')[0] ?? '/';
        let pathMatched = false;
        for (const r of routes) {
          const m = r.pattern.exec(p);
          if (!m) continue;
          pathMatched = true;
          if (r.method !== req.method) continue;
          const reply = await r.handler({ req, res, params: m.slice(1) });
          if (reply) send(reply.status, reply.body);
          return;
        }
        const web = deps.config.webDir;
        const isWebPath = !['/api', '/plugins', '/ws'].some((x) => p === x || p.startsWith(`${x}/`));
        if (!pathMatched && web && isWebPath && (req.method === 'GET' || req.method === 'HEAD') && serveWeb(req, res, web)) return;
        throw pathMatched ? new HttpError(405, 'METHOD_NOT_ALLOWED', 'méthode non autorisée') : new HttpError(404, 'NOT_FOUND', 'introuvable');
      } catch (e) {
        const h = toHttpError(e, log);
        if (h.status === 413) {
          // answer now, discard the rest of the upload (never buffered), hard-drop the socket after 2 s
          req.resume();
          setTimeout(() => !req.complete && req.destroy(), 2000).unref();
        }
        send(h.status, { error: { code: h.code, message: h.message }, ...h.extra });
      }
    })();
  });
}
