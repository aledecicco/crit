import { fullClear } from "./clear";
import { MIN_CURVE_GAMES, rollingRates } from "./curves";
import { clock, percent } from "./format";
import { mean, median } from "./math";
import { hasLanes } from "./modes";
import type { Benchmark, ChampionId, GameRecord, MatchView, Pace, Role } from "./types";

/**
 * One game on a champion, with what is known of it: everything for a game Crit recorded, the score
 * and farm alone for a game from Riot's record of another player.
 */
export interface Played {
  /** Unix time in milliseconds. */
  at: number;
  won: boolean | null;
  seconds: number;
  role: Role | null;
  score: { kills: number; deaths: number; assists: number } | null;
  cs: number | null;
  /** CS by 20:00, which the usual farm is told at; null for a shorter game or one without its minutes. */
  csAtTwenty: number | null;
  gold: number | null;
  damage: number | null;
  vision: number | null;
  /** The first clear's time when all six camps were done. */
  clear: number | null;
  /** The lane opponent's champion, by Data Dragon id. */
  opponent: string | null;
}

/** CS a minute is told over the first 20 minutes, before games start to end. */
const FARM_MINUTES = 20;
/** Queues played on Summoner's Rift with lanes. */
const RIFT_QUEUES = [400, 420, 430, 440, 490];

/** The player's recorded games on a champion, newest first. */
export const fromRecords = (newestFirst: GameRecord[], slug: string): Played[] =>
  newestFirst
    .filter((g) => g.champion === slug && hasLanes(g.mode))
    .map((g) => {
      const line = g.teams?.flatMap((t) => t.players).find((p) => p.me) ?? null;
      // The scoreboard counts CS in tens: the count at the last whole minute stands when it is higher.
      const cs = Math.max(line?.cs ?? 0, g.cs.at(-1) ?? 0);
      return {
        at: g.ended_at,
        won: g.won,
        seconds: g.seconds,
        role: g.role,
        score: line ? { kills: line.kills, deaths: line.deaths, assists: line.assists } : null,
        cs: line || g.cs.length > 0 ? cs : null,
        csAtTwenty: g.cs[FARM_MINUTES - 1] ?? null,
        gold: line?.gold ?? null,
        damage: line?.damage ?? null,
        vision: line?.vision ?? null,
        clear: fullClear(g.first_clear),
        opponent: g.opponent,
      };
    });

/** A player's games on a champion from Riot's record of them, newest first. */
export const fromMatches = (newestFirst: MatchView[], champion: ChampionId): Played[] =>
  newestFirst
    .filter((m) => m.champion === champion && !m.remake && RIFT_QUEUES.includes(m.queue_id))
    .map((m) => ({
      at: m.started_at + m.duration_seconds * 1000,
      won: m.win,
      seconds: m.duration_seconds,
      role: m.role,
      score: { kills: m.kills, deaths: m.deaths, assists: m.assists },
      cs: m.creep_score,
      csAtTwenty: null,
      gold: null,
      damage: null,
      vision: null,
      clear: null,
      opponent: null,
    }));

/** A number a minute over the games that have it; null when none does. */
function aMinute(games: Played[], read: (g: Played) => number | null): number | null {
  const counted = games.flatMap((g) => {
    const value = read(g);
    return value === null || g.seconds <= 0 ? [] : [{ value, seconds: g.seconds }];
  });
  const minutes = counted.reduce((sum, g) => sum + g.seconds, 0) / 60;
  return minutes > 0 ? counted.reduce((sum, g) => sum + g.value, 0) / minutes : null;
}

const averaged = (values: number[]) => (values.length > 0 ? mean(values) : null);

/** The role most of the games were played in; of two played as often, the one played last. */
export function mostPlayedRole(newestFirst: Played[]): Role | null {
  const count = new Map<Role, number>();
  for (const g of newestFirst) if (g.role) count.set(g.role, (count.get(g.role) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

export interface Record {
  won: number;
  lost: number;
  rate: number;
}

function record(games: { won: boolean | null }[]): Record | null {
  const decided = games.filter((g) => g.won !== null);
  const won = decided.filter((g) => g.won).length;
  return decided.length > 0 ? { won, lost: decided.length - won, rate: won / decided.length } : null;
}

/** Games against a lane opponent before they are listed. */
const FACED = 2;
/** Lane opponents listed. */
const OPPONENTS = 6;
/** The latest games CS a minute is read from, beside the usual. */
export const RECENT_GAMES = 10;

export interface Summary {
  games: number;
  record: Record | null;
  /** Kills, deaths and assists a game, over the games whose score is known. */
  score: { kills: number; deaths: number; assists: number } | null;
  cs: number | null;
  gold: number | null;
  damage: number | null;
  vision: number | null;
  /** The win rate as the games went by, oldest first, and when the game at each point ended. */
  rates: number[];
  rateAts: number[];
  /** Full first clears, oldest first, with when each game ended, the fastest and the middle one; null with none. */
  clears: { times: number[]; ats: number[]; fastest: number; usual: number; latest: number } | null;
  /** The lane opponents faced most, most faced first. */
  opponents: { slug: string; won: number; lost: number }[];
}

/** What a player's games on a champion add up to. */
export function summary(newestFirst: Played[]): Summary {
  const oldestFirst = newestFirst.toReversed();
  const scored = newestFirst.flatMap((g) => (g.score ? [g.score] : []));
  const cleared = oldestFirst.filter((g) => g.clear !== null);
  const times = cleared.map((g) => g.clear ?? 0);
  const decided = oldestFirst.filter((g) => g.won !== null);
  const faced = new Map<string, Played[]>();
  for (const g of newestFirst) {
    if (g.opponent && g.won !== null) faced.set(g.opponent, [...(faced.get(g.opponent) ?? []), g]);
  }
  return {
    games: newestFirst.length,
    record: record(newestFirst),
    score:
      scored.length > 0
        ? {
            kills: mean(scored.map((s) => s.kills)),
            deaths: mean(scored.map((s) => s.deaths)),
            assists: mean(scored.map((s) => s.assists)),
          }
        : null,
    cs: aMinute(newestFirst, (g) => g.cs),
    gold: aMinute(newestFirst, (g) => g.gold),
    damage: aMinute(newestFirst, (g) => g.damage),
    vision: averaged(newestFirst.flatMap((g) => (g.vision === null ? [] : [g.vision]))),
    rates: rollingRates(decided.map((g) => g.won === true)),
    rateAts: decided.slice(MIN_CURVE_GAMES - 1).map((g) => g.at),
    clears:
      times.length > 0
        ? {
            times,
            ats: cleared.map((g) => g.at),
            fastest: Math.min(...times),
            usual: median(times),
            latest: times.at(-1) ?? 0,
          }
        : null,
    opponents: [...faced]
      .filter(([, games]) => games.length >= FACED)
      .sort((a, b) => b[1].length - a[1].length)
      .slice(0, OPPONENTS)
      .map(([slug, games]) => {
        const won = games.filter((g) => g.won).length;
        return { slug, won, lost: games.length - won };
      }),
  };
}

/** CS a minute over the first 20 minutes: the player's, the usual for the champion and role, and where theirs stands. */
export interface Farm {
  you: number;
  usual: number;
  /** Ahead or behind once the player's leaves the middle half of players. */
  standing: Pace["standing"];
}

/** The player's farm in their latest games in a role beside the usual there; null without both. */
export function farm(newestFirst: Played[], role: Role | null, benchmark: Benchmark | null): Farm | null {
  const reached = newestFirst
    .filter((g) => g.role === role)
    .slice(0, RECENT_GAMES)
    .flatMap((g) => g.csAtTwenty ?? []);
  const usual = benchmark?.cs[FARM_MINUTES - 1];
  if (reached.length === 0 || !usual) return null;
  const you = median(reached);
  return {
    you: you / FARM_MINUTES,
    usual: usual.mid / FARM_MINUTES,
    standing: you > usual.high ? "ahead" : you < usual.low ? "behind" : "even",
  };
}

/** Games on each side of a comparison before it is told. */
const SIDE_GAMES = 5;
/** Games on the champion, and on the others, before the two are compared. */
const POOL_GAMES = 10;
/** How far apart two win rates stand before the difference is told. */
const APART = 0.1;
/** Where a game's length is split, in seconds: the split that tells the two halves furthest apart is told. */
const SPLITS = [25 * 60, 30 * 60];

/**
 * What stands out in a player's games on a champion, each a plain sentence: how they do in short
 * games against long ones, and on this champion against their others.
 */
export function facts(newestFirst: Played[], name: string, others: { won: boolean | null }[] = []): string[] {
  const out: string[] = [];
  const split = SPLITS.flatMap((at) => {
    const [short, long] = [
      record(newestFirst.filter((g) => g.seconds < at)),
      record(newestFirst.filter((g) => g.seconds >= at)),
    ];
    if (!short || !long || short.won + short.lost < SIDE_GAMES || long.won + long.lost < SIDE_GAMES) return [];
    return [{ at, short, long, gap: Math.abs(short.rate - long.rate) }];
  }).sort((a, b) => b.gap - a.gap)[0];
  if (split && split.gap >= APART) {
    out.push(
      `Games on ${name} that end before ${clock(split.at)} are won ${percent(split.short.rate)} of the time, longer ones ${percent(split.long.rate)}.`,
    );
  }
  const [here, there] = [record(newestFirst), record(others)];
  if (
    here &&
    there &&
    here.won + here.lost >= POOL_GAMES &&
    there.won + there.lost >= POOL_GAMES &&
    Math.abs(here.rate - there.rate) >= APART / 2
  ) {
    out.push(`${percent(here.rate)} of games won on ${name}, against ${percent(there.rate)} on every other champion.`);
  }
  return out;
}
