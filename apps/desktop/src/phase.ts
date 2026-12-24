import type { ChampSelect, GameRecord, LivePlayer, LiveView, QueuePhase } from "./types";

/** Where the player is in a game session, which the Now tab follows. */
export type LivePhase = "home" | "draft" | "game" | "after";

/** How long after a game the Now tab keeps showing it, unless the player moves on sooner. */
export const AFTER_MS = 30 * 60_000;

export const PHASE_LABEL: Record<LivePhase, string> = {
  home: "Home",
  draft: "Champ select",
  game: "In game",
  after: "After game",
};

/**
 * The phase from what the client says: champion select and a running game come first (from the
 * client's own word that one is loading, before the game itself answers), then the latest recorded
 * game while it is fresh and the player has not moved on from it.
 */
export function livePhase(
  select: ChampSelect | null,
  players: LivePlayer[] | null,
  queue: QueuePhase | null,
  latest: GameRecord | undefined,
  now: number,
  movedOnFrom: number | null,
): LivePhase {
  if (select) return "draft";
  if (players || queue === "in_game") return "game";
  if (latest && latest.ended_at !== movedOnFrom && now - latest.ended_at < AFTER_MS) return "after";
  return "home";
}

/** A game that ends before this many seconds is a remake: no record of it is kept. */
export const SHORTEST_GAME = 5 * 60;

/** A game as it last stood while it ran: who the player was and how far in it was. */
export interface Seen {
  champion: string;
  skin: number | null;
  /** Whole seconds since the game started. */
  seconds: number;
}

/** The running game as it stands, to be remembered once it is gone; null before it says who plays. */
export function seen(players: LivePlayer[] | null, view: LiveView | null): Seen | null {
  const me = players?.find((p) => p.is_me);
  return me && view ? { champion: me.champion, skin: me.skin, seconds: view.at } : null;
}

/** Whether a game that ended as it last stood was a remake. */
export const remade = (last: Seen | null): last is Seen => last !== null && last.seconds < SHORTEST_GAME;
