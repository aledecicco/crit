/** How a slice of the player's games compares with the rest of them. */
export type Verdict = "better" | "worse" | "same";

/** Win-rate points a slice must sit above or below the rest to be called better or worse. */
export const MARGIN = 0.05;

export const verdictOf = (rate: number, other: number): Verdict =>
  rate - other >= MARGIN ? "better" : rate - other <= -MARGIN ? "worse" : "same";

/** A gap that would come up by chance more often than this, with nothing behind it, is not called. */
export const CHANCE = 0.1;

/**
 * How often chance alone would split the wins at least this unevenly between a slice of games and
 * the rest, either way: Fisher's exact test. A few games make almost any gap likely; many make a
 * small one telling.
 */
export function chance(wins: number, games: number, otherWins: number, otherGames: number): number {
  const [all, won] = [games + otherGames, wins + otherWins];
  const logs = [0];
  for (let n = 1; n <= all; n++) logs.push((logs[n - 1] ?? 0) + Math.log(n));
  const choose = (n: number, k: number) => (logs[n] ?? 0) - (logs[k] ?? 0) - (logs[n - k] ?? 0);
  /** How likely the slice is to hold exactly `k` of the wins when they fall anywhere. */
  const likely = (k: number) => Math.exp(choose(won, k) + choose(all - won, games - k) - choose(all, games));
  const seen = likely(wins);
  let sum = 0;
  for (let k = Math.max(0, games - (all - won)); k <= Math.min(games, won); k++) {
    if (likely(k) <= seen * (1 + 1e-9)) sum += likely(k);
  }
  return Math.min(1, sum);
}
