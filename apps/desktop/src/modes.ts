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

/**
 * Whether Crit has numbers for a mode's champions and builds. ARAM has its own. Arena has none
 * here: Riot does not allow win rates for Arena or its augments. The special modes that come and
 * go have no games behind them.
 */
export const hasNumbers = (mode: GameMode | undefined) => (mode ?? "rift") === "rift" || mode === "aram";
