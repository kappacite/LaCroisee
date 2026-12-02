import type { PlayerId, PlayerView } from '@webgames/engine';
import { z } from 'zod';
import type { LobbyInfo } from '../rooms/rooms.js';

export const PROTOCOL_VERSION = 1;

const auth = z.strictObject({ v: z.literal(1), type: z.literal('auth'), token: z.string().min(1).max(128) });
const start = z.strictObject({ v: z.literal(1), type: z.literal('start') });
const action = z.strictObject({
  v: z.literal(1),
  type: z.literal('action'),
  name: z.string().min(1).max(64),
  payload: z.unknown(),
});
const clientMessage = z.discriminatedUnion('type', [auth, start, action]);

export type ClientMessage =
  | { v: 1; type: 'auth'; token: string }
  | { v: 1; type: 'start' }
  | { v: 1; type: 'action'; name: string; payload: unknown };
export type ServerMessage =
  | { v: 1; type: 'welcome'; code: string; seat: PlayerId }
  | { v: 1; type: 'lobby'; lobby: LobbyInfo }
  | { v: 1; type: 'view'; view: PlayerView<unknown> }
  | { v: 1; type: 'error'; code: string; message: string; detail?: unknown };

/** Untrusted text -> typed message. `error` is the protocol error code to send back. */
export function parseClientMessage(raw: string): ClientMessage | { error: 'BAD_MESSAGE' | 'PROTOCOL_VERSION' } {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { error: 'BAD_MESSAGE' };
  }
  if (typeof json === 'object' && json !== null && !Array.isArray(json) && 'v' in json && json.v !== PROTOCOL_VERSION) {
    return { error: 'PROTOCOL_VERSION' };
  }
  const r = clientMessage.safeParse(json);
  return r.success ? (r.data as ClientMessage) : { error: 'BAD_MESSAGE' };
}
