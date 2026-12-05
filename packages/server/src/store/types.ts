import type { GameResult, LoggedAction, MatchState, PlayerId } from '@webgames/engine';
import type { Manifest } from '@webgames/sdk/manifest';

export type RoomStatus = 'lobby' | 'playing' | 'finished';
export interface RoomRecord {
  code: string;
  pluginId: string;
  pluginVersion: string;
  status: RoomStatus;
  seed: string;
  match: MatchState<unknown> | null;
  result: GameResult | null;
  source: 'human' | 'simulated';
  createdAt: number;
  updatedAt: number;
}
export interface PlayerRecord {
  roomCode: string;
  seat: PlayerId;
  name: string;
  tokenHash: string;
  isHost: boolean;
}
/** removed : supprimé par l'admin (fichiers effacés) ; gardé pour que les jeux embarqués ne reviennent pas au redémarrage. */
export type PluginStatus = 'active' | 'disabled' | 'removed';
export interface PluginRecord {
  id: string;
  version: string;
  manifest: Manifest;
  sha256: string;
  status: PluginStatus;
  installedAt: number;
}

export interface RoomStore {
  createRoom(room: RoomRecord): void;
  getRoom(code: string): RoomRecord | undefined;
  /** Throws if the room does not exist. */
  updateRoom(code: string, patch: Partial<Pick<RoomRecord, 'status' | 'match' | 'result' | 'updatedAt'>>): void;
  /** Throws if the room does not exist. */
  addPlayer(p: PlayerRecord): void;
  getPlayers(code: string): PlayerRecord[];
  findByTokenHash(tokenHash: string): { room: RoomRecord; player: PlayerRecord } | undefined;
  /** Atomic: appends the action (seq = match.seq) AND records match/status/result/updatedAt. Throws on duplicate seq, leaving the room untouched. */
  commitAction(
    code: string,
    action: LoggedAction,
    match: MatchState<unknown>,
    status: RoomStatus,
    result: GameResult | null,
    now: number,
  ): void;
  getActions(code: string): LoggedAction[];
  listFinished(pluginId?: string): RoomRecord[];
  /** Deletes non-finished rooms with updatedAt < olderThan (and their players/actions). Returns the count. */
  purgeAbandoned(olderThan: number): number;
  /** Deletes the non-finished rooms of one plugin version (and their players/actions). Returns the count. */
  deleteUnfinished(pluginId: string, version: string): number;
  addPlugin(p: PluginRecord): void;
  getPlugin(id: string, version: string): PluginRecord | undefined;
  listPlugins(): PluginRecord[];
  setPluginStatus(id: string, version: string, status: PluginStatus): void;
  close(): void;
}
