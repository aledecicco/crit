import type { Point } from "./chart";
import { type Fight, fights, winner, wonText } from "./fights";
import { clock, whole } from "./format";
import type { IconName } from "./icons";
import { listed, objective } from "./story";
import type { PlayerTimeline } from "./types";

/** What one side did within this long, in milliseconds, is one mark. */
export const MARK_SPAN = 60_000;

type Side = "ours" | "theirs" | "even";

/** What one side did at one time of the game, under the gold. */
export interface Mark {
  /** Seconds. */
  at: number;
  /** Whose it was; `even` is a fight neither team won. */
  side: Side;
  /** One of each kind of thing it holds, in the order they came. */
  glyphs: IconName[];
  /** The mark in a sentence, its time first. */
  text: string;
}

export interface GoldGraph {
  /** The player's team's gold minus the enemy's, from the start: seconds and gold. */
  lead: Point[];
  /** The last second drawn. */
  end: number;
  marks: Mark[];
}

/** One thing a mark holds. */
type Part = { at: number; side: Side } & ({ glyph: "fight"; fight: Fight } | { glyph: Glyph; name: string });
type Glyph = "monster" | "inhibitor" | "tower";

const WHO = { ours: "Your team", theirs: "The enemy" } as const;

function sentence(side: Side, parts: Part[]): string {
  const fought = parts.flatMap((part) => (part.glyph === "fight" ? [wonText(part.fight)] : []));
  if (side === "even") return `${fought.map((f) => f.replace(/^a/, "A")).join(". ")}.`;
  const taken = parts.flatMap((part) => (part.glyph === "fight" ? [] : [part.name]));
  return `${WHO[side]} ${[...fought, ...(taken.length > 0 ? [`took ${listed(taken)}`] : [])].join(", and ")}.`;
}

function marks(t: PlayerTimeline, end: number): Mark[] {
  const parts: Part[] = fights(t.kills ?? []).map((fight) => ({
    at: fight.at,
    side: winner(fight),
    glyph: "fight",
    fight,
  }));
  for (const e of t.events) {
    if (e.kind !== "monster" && e.kind !== "building") continue;
    const glyph = e.kind === "monster" ? "monster" : e.inhibitor ? "inhibitor" : "tower";
    parts.push({ at: e.at, side: e.ours ? "ours" : "theirs", glyph, name: objective(e) });
  }
  const groups: Part[][] = [];
  for (const part of parts.sort((a, b) => a.at - b.at)) {
    const open = groups.findLast((g) => g[0]?.side === part.side);
    if (open?.[0] && part.at - open[0].at <= MARK_SPAN) open.push(part);
    else groups.push([part]);
  }
  return groups.flatMap((group) => {
    const first = group[0];
    if (!first) return [];
    const at = Math.min(first.at / 1000, end);
    return {
      at,
      side: first.side,
      glyphs: [...new Set(group.map((part) => part.glyph))],
      text: `${clock(at)} · ${sentence(first.side, group)}`,
    };
  });
}

/**
 * The gold between the teams over one game with what either team did along it, from Riot's record;
 * null for a game too short to draw. The last minute Riot counts is the game's end, not a whole one.
 */
export function goldGraph(t: PlayerTimeline): GoldGraph | null {
  if (t.gold_lead.length < 2) return null;
  const lead = t.gold_lead.map(
    (gold, i): Point => [Math.min((i + 1) * 60, Math.max(t.duration, i * 60 + 1)), gold] as const,
  );
  const end = lead.at(-1)?.[0] ?? 0;
  return { lead: [[0, 0], ...lead], end, marks: marks(t, end) };
}

/** The gold between the teams at one moment, in words. */
export const leadText = (gold: number) =>
  gold === 0 ? "Level" : `${gold > 0 ? WHO.ours : WHO.theirs} ${whole(Math.abs(gold))} gold ahead`;
