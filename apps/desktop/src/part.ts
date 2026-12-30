import { plural } from "./format";
import type { GameRecord, ScoreLine } from "./types";

/** One number of the player's set against their own team's. */
export interface Measure {
  key: "fights" | "damage" | "taken" | "gold" | "deaths";
  label: string;
  value: number;
  /** The player's share of the team's total; null when the team's total is nothing. */
  share: number | null;
  /** Where the player stands on the team, 1 being the most; for deaths, 1 is the fewest. */
  rank: number;
  /** How many are on the team. */
  of: number;
  /** Whether a teammate has the same number, so the player neither leads nor trails alone. */
  tied: boolean;
}

/** The player's part in a game without lanes: each number against their team, and what stands out. */
export interface Part {
  measures: Measure[];
  /** What stands out, the most telling first. */
  reads: string[];
}

/** A champion has to take this many of the player's lives, and this share of them, to be named. */
const NEMESIS_DEATHS = 3;
const NEMESIS_SHARE = 1 / 3;
/** A team this small has no most or least to speak of. */
const RANKED_FROM = 3;
/** The most reads shown. */
const READS = 3;

const sum = (numbers: number[]) => numbers.reduce((total, n) => total + n, 0);

function measure(
  key: Measure["key"],
  label: string,
  team: ScoreLine[],
  me: ScoreLine,
  of: (line: ScoreLine) => number | null,
  total: number | null = null,
): Measure | null {
  const values = team.map(of);
  const mine = of(me);
  if (mine === null || values.some((v) => v === null)) return null;
  const all = values as number[];
  const whole = total ?? sum(all);
  // Deaths rank the other way: the fewest stands first.
  const ahead = all.filter((v) => (key === "deaths" ? v < mine : v > mine)).length;
  return {
    key,
    label,
    value: mine,
    share: whole > 0 ? Math.min(1, mine / whole) : null,
    rank: ahead + 1,
    of: team.length,
    tied: all.filter((v) => v === mine).length > 1,
  };
}

/** The champion that killed the player most, when it took enough of their lives to name. */
export function nemesis(game: GameRecord): { killer: string; count: number; total: number } | null {
  const by = new Map<string, number>();
  for (const death of game.deaths) if (death.killer) by.set(death.killer, (by.get(death.killer) ?? 0) + 1);
  const [killer, count] = [...by].toSorted((a, b) => b[1] - a[1])[0] ?? [null, 0];
  const total = game.deaths.length;
  return killer && count >= NEMESIS_DEATHS && count / total >= NEMESIS_SHARE ? { killer, count, total } : null;
}

/**
 * The player's part in a game read by its fights, as ARAM and Arena are: their kills, damage,
 * damage taken, gold and deaths against their own team's, from the scoreboard the game showed at
 * its end. Null without that scoreboard, or when the player had no team.
 */
export function partOf(game: GameRecord, name: (slug: string) => string): Part | null {
  const team = game.teams?.find((t) => t.players.some((p) => p.me))?.players;
  const me = team?.find((p) => p.me);
  if (!team || !me || team.length < 2) return null;
  const measures = [
    measure("fights", "Kills and assists", team, me, (p) => p.kills + p.assists, sum(team.map((p) => p.kills))),
    measure("damage", "Damage", team, me, (p) => p.damage),
    measure("taken", "Damage taken", team, me, (p) => p.damage_taken),
    measure("gold", "Gold", team, me, (p) => p.gold),
    measure("deaths", "Deaths", team, me, (p) => p.deaths),
  ].flatMap((m) => m ?? []);
  const at = (key: Measure["key"]) => measures.find((m) => m.key === key);
  // A number shared with a teammate is neither the most nor the least.
  const first = (key: Measure["key"]) => at(key)?.rank === 1 && !at(key)?.tied;
  const last = (key: Measure["key"]) => at(key)?.rank === team.length;
  const reads: string[] = [];
  if (team.length >= RANKED_FROM) {
    if (first("damage")) reads.push("Most damage on your team.");
    else if (last("damage")) reads.push("Least damage on your team.");
    if (last("deaths") && me.deaths > 0) reads.push("Most deaths on your team.");
    else if (first("deaths")) reads.push("Fewest deaths on your team.");
    if (first("fights")) reads.push("In on more kills than anyone on your team.");
    if (first("taken")) reads.push("You took the most damage on your team.");
  }
  const worst = nemesis(game);
  if (worst)
    reads.push(
      `${name(worst.killer)} killed you ${plural(worst.count, "time")}, of your ${plural(worst.total, "death")}.`,
    );
  return { measures, reads: reads.slice(0, READS) };
}

/** A place as it is said: 1st, 2nd, 3rd, 4th. */
export function ordinal(n: number): string {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${suffix}`;
}
