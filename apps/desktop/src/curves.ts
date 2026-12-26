import type { GameRecord, Role } from "./types";

/** Games a win rate is read over, so one game does not swing the line. */
export const WINDOW = 10;
/** Games on a champion before its line starts. */
export const MIN_CURVE_GAMES = 5;

export interface Curve {
  champion: string;
  role: Role | null;
  games: number;
  wins: number;
  /**
   * The win rate over the latest `WINDOW` decided games as each one ended, oldest first, from the
   * `MIN_CURVE_GAMES`th on: over all of them until there are `WINDOW`.
   */
  rates: number[];
  /** When the game at each point of `rates` ended. */
  ats: number[];
}

/** The win rate over the latest `WINDOW` results as each came, from the `MIN_CURVE_GAMES`th on. */
export function rollingRates(oldestFirst: boolean[]): number[] {
  return oldestFirst.slice(MIN_CURVE_GAMES - 1).map((_, i) => {
    const latest = oldestFirst.slice(Math.max(0, i + MIN_CURVE_GAMES - WINDOW), i + MIN_CURVE_GAMES);
    return latest.filter(Boolean).length / latest.length;
  });
}

/** A win rate as the pointer reads it off a line: "70%". */
export const rateText = (rate: number) => `${Math.round(rate * 100)}%`;

const mostPlayed = <T>(values: T[]): T | null => {
  const counts = new Map<T, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
};

/** Each champion the player has played with how their win rate on it moved, most played first. */
export function curves(newestFirst: GameRecord[]): Curve[] {
  const byChampion = new Map<string, GameRecord[]>();
  // Each champion's games oldest first; of two played as often, the one played last stays ahead.
  for (const g of newestFirst) byChampion.set(g.champion, [g, ...(byChampion.get(g.champion) ?? [])]);
  return [...byChampion]
    .map(([champion, games]) => {
      const decided = games.filter((g) => g.won !== null);
      return {
        champion,
        role: mostPlayed(games.flatMap((g) => (g.role ? [g.role] : []))),
        games: games.length,
        wins: games.filter((g) => g.won).length,
        rates: rollingRates(decided.map((g) => g.won === true)),
        ats: decided.slice(MIN_CURVE_GAMES - 1).map((g) => g.ended_at),
      };
    })
    .sort((a, b) => b.games - a.games);
}
