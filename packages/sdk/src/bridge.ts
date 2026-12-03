import type { PlayerId, PlayerView } from '@webgames/engine';

export const BRIDGE_VERSION = 1;
export type Theme = 'light' | 'dark';

export interface PlayerInfo {
  id: PlayerId;
  name: string;
}

export type HostToFrame =
  | { wg: 1; type: 'init'; me: PlayerId; theme: Theme; players: PlayerInfo[] }
  | { wg: 1; type: 'view'; view: PlayerView<unknown> }
  | { wg: 1; type: 'error'; code: string; message: string; detail?: unknown }
  | { wg: 1; type: 'theme'; theme: Theme };

export type FrameToHost =
  | { wg: 1; type: 'ready' }
  | { wg: 1; type: 'act'; name: string; payload: unknown };

const isRecord = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
const isTheme = (x: unknown): x is Theme => x === 'light' || x === 'dark';

const isPlayers = (x: unknown): x is PlayerInfo[] =>
  Array.isArray(x) &&
  x.length <= 100 &&
  x.every((p) => isRecord(p) && typeof p.id === 'string' && typeof p.name === 'string' && p.name.length >= 1 && p.name.length <= 24);

export function isFrameToHost(x: unknown): x is FrameToHost {
  if (!isRecord(x) || x.wg !== BRIDGE_VERSION) return false;
  if (x.type === 'ready') return true;
  return x.type === 'act' && typeof x.name === 'string' && x.name.length >= 1 && x.name.length <= 64;
}

export function isHostToFrame(x: unknown): x is HostToFrame {
  if (!isRecord(x) || x.wg !== BRIDGE_VERSION) return false;
  switch (x.type) {
    case 'init':
      // players absent = ancien hôte : accepté (le client le traite comme []).
      return typeof x.me === 'string' && isTheme(x.theme) && (x.players === undefined || isPlayers(x.players));
    case 'view':
      return isRecord(x.view);
    case 'error':
      return typeof x.code === 'string' && typeof x.message === 'string';
    case 'theme':
      return isTheme(x.theme);
    default:
      return false;
  }
}
