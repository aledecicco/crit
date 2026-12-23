import type { Point } from "./chart";
import { clock, whole } from "./format";
import type { IconName } from "./icons";
import { listed, objective } from "./story";
import type { PlayerTimeline, TeamKill } from "./types";

/** The longest wait between two kills of one fight, in milliseconds. */
export const FIGHT_GAP = 15_000;
/** Kills that make a fight. */
export const FIGHT_KILLS = 3;
/** What one side did within this long, in milliseconds, is one mark. */
export const MARK_SPAN = 60_000;

/** Kills close together; `at` is when the first fell, in milliseconds. */
export interface Fight {
  at: number;
  ours: number;
  theirs: number;
}

/** The game's fights, in order: `FIGHT_KILLS` or more kills, none more than `FIGHT_GAP` after the one before. */
export function fights(kills: readonly TeamKill[]): Fight[] {
  const found: (Fight & { last: number })[] = [];
  for (const kill of [...kills].sort((a, b) => a.at - b.at)) {
    const open = found.at(-1);
    const fight = open && kill.at - open.last <= FIGHT_GAP ? open : { at: kill.at, ours: 0, theirs: 0, last: 0 };
    if (fight !== open) found.push(fight);
    fight.last = kill.at;
    if (kill.ours) fight.ours++;
    else fight.theirs++;
  }
  return found.filter((f) => f.ours + f.theirs >= FIGHT_KILLS).map(({ at, ours, theirs }) => ({ at, ours, theirs }));
}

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
  const fought = parts.flatMap((part) => {
    if (part.glyph !== "fight") return [];
    const [won, lost] = [Math.max(part.fight.ours, part.fight.theirs), Math.min(part.fight.ours, part.fight.theirs)];
    return side === "even"
      ? `a fight, ${won} kills each`
      : `won a fight, ${won} kills for ${lost === 0 ? "none" : lost}`;
  });
  if (side === "even") return `${fought.map((f) => f.replace(/^a/, "A")).join(". ")}.`;
  const taken = parts.flatMap((part) => (part.glyph === "fight" ? [] : [part.name]));
  return `${WHO[side]} ${[...fought, ...(taken.length > 0 ? [`took ${listed(taken)}`] : [])].join(", and ")}.`;
}

function marks(t: PlayerTimeline, end: number): Mark[] {
  const parts: Part[] = fights(t.kills ?? []).map((fight) => ({
    at: fight.at,
    side: fight.ours === fight.theirs ? "even" : fight.ours > fight.theirs ? "ours" : "theirs",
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
