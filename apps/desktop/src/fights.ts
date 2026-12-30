import { plural } from "./format";
import type { TeamKill } from "./types";

/** The longest wait between two kills of one fight, in milliseconds. */
export const FIGHT_GAP = 15_000;
/** How far apart on the map two kills of one fight with no player in common can be, in the game's own units. */
export const FIGHT_REACH = 2_500;
/** Kills that make a fight. */
export const FIGHT_KILLS = 3;

/** Kills that belong together; times are milliseconds since the game started. */
export interface Fight {
  /** When the first fell. */
  at: number;
  /** When the last fell. */
  end: number;
  /** Kills for the player's team, and for the enemy. */
  ours: number;
  theirs: number;
  /** Whether the player killed, helped or died in it. */
  mine: boolean;
}

/** Whether two kills are of one fight: a player in both, or close on the map where the game says where. */
function together(a: TeamKill, b: TeamKill): boolean {
  if (a.who.some((player) => b.who.includes(player))) return true;
  return a.spot !== null && b.spot !== null && Math.hypot(a.spot[0] - b.spot[0], a.spot[1] - b.spot[1]) <= FIGHT_REACH;
}

/**
 * The game's fights, in order. A kill joins a fight whose last kill fell no more than `FIGHT_GAP`
 * before it and that it shares a player or a place with, so two skirmishes going on at once in two
 * parts of the map stay two; `FIGHT_KILLS` kills or more are a fight. The running game says who was
 * in a kill but not where, so there only the players join kills.
 */
export const fights = (kills: readonly TeamKill[]): Fight[] =>
  fightKills(kills).map((group) => ({
    at: group[0]?.at ?? 0,
    end: group.at(-1)?.at ?? 0,
    ours: group.filter((kill) => kill.ours).length,
    theirs: group.filter((kill) => !kill.ours).length,
    mine: group.some((kill) => kill.mine),
  }));

/** The kills of each of the game's fights, in the order `fights` gives them. */
export function fightKills(kills: readonly TeamKill[]): TeamKill[][] {
  const groups: TeamKill[][] = [];
  for (const kill of [...kills].sort((a, b) => a.at - b.at)) {
    const joined = groups.filter(
      (group) => kill.at - (group.at(-1)?.at ?? 0) <= FIGHT_GAP && group.some((other) => together(kill, other)),
    );
    // A kill that belongs to two fights so far makes them one.
    const group = [...joined.flat(), kill].sort((a, b) => a.at - b.at);
    for (const old of joined) groups.splice(groups.indexOf(old), 1);
    groups.push(group);
  }
  return groups.filter((group) => group.length >= FIGHT_KILLS).sort((a, b) => (a[0]?.at ?? 0) - (b[0]?.at ?? 0));
}

/** Who a fight went to; `even` when each side lost as many. */
export const winner = (fight: Fight): "ours" | "theirs" | "even" =>
  fight.ours === fight.theirs ? "even" : fight.ours > fight.theirs ? "ours" : "theirs";

/** A fight as the end of a sentence about the side that won it: "won a fight, 4 kills for 1". */
export function wonText(fight: Fight): string {
  const [won, lost] = [Math.max(fight.ours, fight.theirs), Math.min(fight.ours, fight.theirs)];
  return won === lost
    ? `a fight, ${plural(won, "kill")} each`
    : `won a fight, ${plural(won, "kill")} for ${lost === 0 ? "none" : lost}`;
}

/** How long before a fight a death still stands beside it, in milliseconds. */
export const BEFORE_FIGHT = 30_000;
/** Slack between a death as the game told it, in whole seconds, and the kill that was it. */
const SAME_KILL = 2_000;

/** The fight the player's team lost that began with the death at `at` seconds, or inside `BEFORE_FIGHT` after it. */
export const lostAfter = (at: number, all: readonly Fight[]): Fight | null =>
  all.find(
    (fight) => winner(fight) === "theirs" && fight.at >= at * 1000 - SAME_KILL && fight.at <= at * 1000 + BEFORE_FIGHT,
  ) ?? null;

/** Fights with the player in them, and as many without, before the two are set side by side. */
export const FIGHTS_TO_TELL = 10;

/** Fights one team won out of those either team did. */
export interface Tally {
  won: number;
  of: number;
}

/** Over many games, the fights the player's team won with the player in them, and without. Even fights count for neither. */
export function fightRecord(games: readonly (readonly TeamKill[] | null)[]): { with: Tally; without: Tally } {
  const record = { with: { won: 0, of: 0 }, without: { won: 0, of: 0 } };
  for (const fight of games.flatMap((kills) => fights(kills ?? []))) {
    const side = winner(fight);
    if (side === "even") continue;
    const tally = fight.mine ? record.with : record.without;
    tally.of++;
    if (side === "ours") tally.won++;
  }
  return record;
}
