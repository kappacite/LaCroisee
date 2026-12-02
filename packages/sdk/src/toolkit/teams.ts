import type { PlayerId, Random } from '@webgames/engine';

/** Shuffles then distributes round-robin: team sizes differ by at most 1. */
export function assignTeams(players: readonly PlayerId[], teamCount: number, random: Random): PlayerId[][] {
  if (!Number.isInteger(teamCount) || teamCount < 1) throw new RangeError(`invalid teamCount: ${teamCount}`);
  const teams: PlayerId[][] = Array.from({ length: teamCount }, () => []);
  random.shuffle(players).forEach((p, i) => teams[i % teamCount]!.push(p));
  return teams;
}
