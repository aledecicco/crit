import { dayLabel, dayOf } from "./days";
import type { GameRecord, Role } from "./types";

/** Decided games on a champion before its line starts, so the first games do not swing it. */
export const MIN_CURVE_GAMES = 5;
/** Days from the first game to the last from which the line steps by week. */
export const WEEKS_FROM_DAYS = 56;

/** The player's record on a champion up to the end of a day or week of play. */
export interface Step {
  /** The day, or the Monday of the week, as local midnight in milliseconds. */
  at: number;
  wins: number;
  games: number;
}

/**
 * How a win rate moved over time: the record up to the end of each day games were played on, or of
 * each week once they span `WEEKS_FROM_DAYS`, oldest first, from the `MIN_CURVE_GAMES`th game on.
 */
export interface Evolution {
  by: "day" | "week";
  steps: Step[];
}

/** The Monday of the week a day is in. */
function weekOf(day: number) {
  const d = new Date(day);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

/** How the win rate over decided games moved, from when each ended and how, in any order. */
export function evolution(results: { at: number; won: boolean }[]): Evolution {
  const oldestFirst = results.map((r) => ({ day: dayOf(r.at), won: r.won })).sort((a, b) => a.day - b.day);
  const [first, last] = [oldestFirst[0]?.day ?? 0, oldestFirst.at(-1)?.day ?? 0];
  const by = last - first >= WEEKS_FROM_DAYS * 86_400_000 ? "week" : "day";
  const steps: Step[] = [];
  let [wins, games] = [0, 0];
  for (const r of oldestFirst) {
    const at = by === "week" ? weekOf(r.day) : r.day;
    wins += r.won ? 1 : 0;
    games += 1;
    if (games < MIN_CURVE_GAMES) continue;
    if (steps.at(-1)?.at === at) steps[steps.length - 1] = { at, wins, games };
    else steps.push({ at, wins, games });
  }
  return { by, steps };
}

/** The line's steps as points over time. */
export const points = (line: Evolution) => line.steps.map((s) => [s.at, s.wins / s.games] as const);

/** A win rate as the pointer reads it off a line: "70%". */
export const rateText = (rate: number) => `${Math.round(rate * 100)}%`;

/** A step as the pointer reads it: "61% · 25W 16L · Yesterday", or "· Week of Dec 21". */
export function stepText(line: Evolution, index: number, now: number) {
  const step = line.steps[index];
  if (!step) return undefined;
  const when =
    line.by === "day"
      ? dayLabel(step.at, now)
      : `Week of ${new Date(step.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
  return `${rateText(step.wins / step.games)} · ${step.wins}W ${step.games - step.wins}L · ${when}`;
}

export interface Curve {
  champion: string;
  role: Role | null;
  games: number;
  wins: number;
  line: Evolution;
}

const mostPlayed = <T>(values: T[]): T | null => {
  const counts = new Map<T, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
};

/** Each champion the player has played with how their win rate on it moved, most played first. */
export function curves(newestFirst: GameRecord[]): Curve[] {
  const byChampion = new Map<string, GameRecord[]>();
  // Of two champions played as often, the one played last stays ahead.
  for (const g of newestFirst) byChampion.set(g.champion, [...(byChampion.get(g.champion) ?? []), g]);
  return [...byChampion]
    .map(([champion, games]) => ({
      champion,
      role: mostPlayed(games.flatMap((g) => (g.role ? [g.role] : []))),
      games: games.length,
      wins: games.filter((g) => g.won).length,
      line: evolution(games.flatMap((g) => (g.won === null ? [] : [{ at: g.ended_at, won: g.won }]))),
    }))
    .sort((a, b) => b.games - a.games);
}
