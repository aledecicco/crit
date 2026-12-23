import type { GameRecord } from "./types";

export interface Against {
  wins: number;
  losses: number;
}

/** The player's record against `opponent`, a Data Dragon id, from their own games. */
export function against(games: GameRecord[], opponent: string): Against {
  const met = games.filter((g) => g.opponent === opponent);
  return {
    wins: met.filter((g) => g.won === true).length,
    losses: met.filter((g) => g.won === false).length,
  };
}
