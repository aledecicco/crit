import type { GameMode } from "./types";

/** Each mode as the player knows it. */
export const MODE_LABEL: Record<GameMode, string> = {
  rift: "Summoner's Rift",
  aram: "ARAM",
  arena: "Arena",
  other: "Special mode",
};

/** Whether a mode has lanes, bans and the CS marks ranked games are measured by: Summoner's Rift alone. */
export const hasLanes = (mode: GameMode | undefined) => (mode ?? "rift") === "rift";

/** The mode of a matchmade queue, by Riot's queue id, as the app's own reader tells it. */
export function modeOfQueue(queue: number): GameMode {
  if ([100, 450, 720, 2400].includes(queue)) return "aram";
  if (queue === 1700 || queue === 1710) return "arena";
  if ([900, 1010, 1020, 1300, 1400, 1900, 2300].includes(queue)) return "other";
  return "rift";
}
