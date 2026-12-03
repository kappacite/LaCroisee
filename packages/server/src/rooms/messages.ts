import type { RoomErrorCode } from './rooms.js';

/** Fixed client-facing texts: RoomError.message may carry internals and is never sent. */
export const ROOM_MESSAGES: Record<RoomErrorCode, string> = {
  INVALID_NAME: 'Pseudo invalide.',
  BAD_TOKEN: 'Jeton invalide.',
  NOT_HOST: "Seul l'hôte peut faire cela.",
  NO_SUCH_PLUGIN: 'Jeu introuvable.',
  NO_SUCH_ROOM: 'Salon introuvable.',
  ROOM_FULL: 'Le salon est complet.',
  ALREADY_STARTED: 'La partie a déjà commencé.',
  NOT_ENOUGH_PLAYERS: 'Pas assez de joueurs.',
  NOT_STARTED: "La partie n'a pas commencé.",
  ACTION_REJECTED: 'Action refusée.',
  RULES_UNAVAILABLE: 'Les règles du jeu sont indisponibles.',
};
