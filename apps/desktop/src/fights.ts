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
export function fights(kills: readonly TeamKill[]): Fight[] {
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
  return groups
    .filter((group) => group.length >= FIGHT_KILLS)
    .map((group) => ({
      at: group[0]?.at ?? 0,
      end: group.at(-1)?.at ?? 0,
      ours: group.filter((kill) => kill.ours).length,
      theirs: group.filter((kill) => !kill.ours).length,
      mine: group.some((kill) => kill.mine),
    }))
    .sort((a, b) => a.at - b.at);
}

/** Who a fight went to; `even` when each side lost as many. */
export const winner = (fight: Fight): "ours" | "theirs" | "even" =>
  fight.ours === fight.theirs ? "even" : fight.ours > fight.theirs ? "ours" : "theirs";

/** A fight as the end of a sentence about the side that won it: "won a fight, 4 kills for 1". */
export function wonText(fight: Fight): string {
  const [won, lost] = [Math.max(fight.ours, fight.theirs), Math.min(fight.ours, fight.theirs)];
  return won === lost ? `a fight, ${won} kills each` : `won a fight, ${won} kills for ${lost === 0 ? "none" : lost}`;
}
