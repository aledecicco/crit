import type { GameRecord, PlayerTimeline } from "./types";

/** Where on the map a death was, from the dead player's side. Their own half says nothing. */
export type Place = "jungle" | "turrets" | "river";

/** Summoner's Rift runs from the blue base at (0, 0) to the red base at about this far along each axis. */
const MAP = 14_870;
/** How near a lane's line a spot is still in that lane. */
const LANE = 1_500;
/** How far toward the enemy base, from 0 to 1, the river ends and their half begins. */
const THEIR_HALF = 0.57;
/** From here on a lane is under their turrets: their outer turrets stand just past the river. */
const THEIR_TURRETS = 0.57;
/** The river is a band about the map's middle. */
const RIVER = 0.45;

/**
 * Where a death at (`x`, `y`) was for a player on the blue side or the red: in the enemy's jungle,
 * in a lane under their turrets, or in the river. Null on the player's own half, in a lane short of
 * their turrets, and for a spot Riot's record does not give (0, 0).
 */
export function placeOf(x: number, y: number, blue: boolean): Place | null {
  if (x === 0 && y === 0) return null;
  const along = (x + y) / (2 * MAP);
  const depth = blue ? along : 1 - along;
  // The lanes: top runs up the left edge and along the top, bottom along the bottom and up the right, mid the diagonal.
  const inLane =
    Math.abs(x - y) < LANE || x < LANE * 1.5 || y < LANE * 1.5 || x > MAP - LANE * 1.5 || y > MAP - LANE * 1.5;
  if (inLane) return depth >= THEIR_TURRETS ? "turrets" : null;
  if (depth >= THEIR_HALF) return "jungle";
  return depth >= RIVER ? "river" : null;
}

/** How near in seconds Riot's time of a death must be to the game's own for the two to be one death. */
const SAME_DEATH = 4;

/**
 * Where each death of a recorded game was, by the death's time in seconds: from Riot's record of
 * the game, which places every kill, and the side the game's scoreboard shows the player on.
 * Empty without either.
 */
export function places(game: GameRecord, timeline: PlayerTimeline | null): Map<number, Place> {
  const found = new Map<number, Place>();
  const side = game.teams?.findIndex((team) => team.players.some((p) => p.me)) ?? -1;
  if (!timeline || side < 0) return found;
  for (const death of game.deaths) {
    const seen = timeline.events.find((e) => e.kind === "death" && Math.abs(e.at / 1000 - death.at) <= SAME_DEATH);
    const place = seen?.kind === "death" ? placeOf(seen.x, seen.y, side === 0) : null;
    if (place) found.set(death.at, place);
  }
  return found;
}

/** A place in the words of a death's causes. */
export const PLACE_TEXT: Record<Place, string> = {
  jungle: "In their jungle",
  turrets: "Under their turrets",
  river: "In the river",
};
