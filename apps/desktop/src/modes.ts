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
