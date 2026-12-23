import type { Point } from "./chart";
import { type Fight, fights, winner, wonText } from "./fights";
import { clock, whole } from "./format";
import type { IconName } from "./icons";
import { listed, takes } from "./story";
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
  /** The same sentence without its time. */
  told: string;
  /** The mark in a few words, to write on the chart: "Fight 3–1 · Dragon". */
  label: string;
}

/** A mark on the gold's line, with how far the gold moved around it. */
export interface Pin {
  mark: Mark;
  /** The gold between the teams when it happened. */
  lead: number;
  /** How far the gold moved toward the player's team from just before it to a while after. */
  change: number;
  /** One of the moments the gold moved most for the side that made it: written on the chart. */
  turned: boolean;
}

/** How long before a mark its gold is read from, and how long after it to, in seconds. */
const BEFORE = 30;
const AFTER = 120;
/** Gold a mark moves before it can be one that turned the game, and how many are written. */
const TURNED = 700;
const WRITTEN = 5;
/** How close two written marks of one side can stand, as a share of the game. */
const APART = 0.12;

/** The gold between the teams at one second, between the minutes that count it. */
export function leadAt(lead: readonly Point[], at: number): number {
  const next = lead.findIndex(([x]) => x >= at);
  if (next < 0) return lead.at(-1)?.[1] ?? 0;
  const [to, before] = [lead[next], lead[next - 1]];
  if (!to) return 0;
  if (!before) return to[1];
  return before[1] + ((to[1] - before[1]) * (at - before[0])) / (to[0] - before[0] || 1);
}

/**
 * Each mark on the gold's line, and the few that turned the game: the ones the gold moved most
 * around, toward the side that made them, standing apart from each other.
 */
export function pins(g: GoldGraph): Pin[] {
  if (g.lead.length === 0) return [];
  const all = g.marks.map((mark): Pin => {
    const change = leadAt(g.lead, Math.min(g.end, mark.at + AFTER)) - leadAt(g.lead, Math.max(0, mark.at - BEFORE));
    return { mark, lead: leadAt(g.lead, mark.at), change, turned: false };
  });
  const toward = (pin: Pin) => (pin.mark.side === "theirs" ? -pin.change : pin.mark.side === "ours" ? pin.change : 0);
  const written: Pin[] = [];
  for (const pin of [...all].sort((a, b) => toward(b) - toward(a))) {
    if (written.length >= WRITTEN || toward(pin) < TURNED) break;
    const near = written.some(
      (w) => w.mark.side === pin.mark.side && Math.abs(w.mark.at - pin.mark.at) < g.end * APART,
    );
    if (near) continue;
    pin.turned = true;
    written.push(pin);
  }
  return all;
}

/** "a dragon" as Dragon, "the Infernal Soul" as Infernal Soul. */
const bare = (name: string) => name.replace(/^(an?|the) /, "").replace(/^./, (c) => c.toUpperCase());

/** Things a label names before it counts the rest. */
const NAMED = 3;

/** A mark in a few words: each kind of thing once, counted ("3 Towers"), the first few named and the rest counted. */
function label(parts: Part[]): string {
  const said = parts.map((part) => {
    if (part.glyph === "fight") {
      const [won, lost] = [Math.max(part.fight.ours, part.fight.theirs), Math.min(part.fight.ours, part.fight.theirs)];
      return `Fight ${won}–${lost}`;
    }
    if (part.glyph === "sword") return `${bare(MULTIKILL[part.kills] ?? "")} kill`;
    return part.stolen ? `Stole ${bare(part.name)}` : bare(part.name);
  });
  const counted = [...new Set(said)].map((one) => {
    const times = said.filter((other) => other === one).length;
    return times > 1 ? `${times} ${one}s` : one;
  });
  const rest = counted.length - NAMED;
  return [...counted.slice(0, NAMED), ...(rest > 0 ? [`+${rest}`] : [])].join(" · ");
}

export interface GoldGraph {
  /** The player's team's gold minus the enemy's, from the start: seconds and gold. Empty without Riot's record. */
  lead: Point[];
  /** The last second drawn. */
  end: number;
  marks: Mark[];
}

/** One thing a mark holds. */
type Part = { at: number; side: Side } & (
  | { glyph: "fight"; fight: Fight }
  | { glyph: Glyph; name: string; stolen: boolean }
  | { glyph: "sword"; kills: number }
);
type Glyph = "monster" | "inhibitor" | "tower" | "soul" | "steal";

/** How long after one kill the player's next still counts toward a multikill, in milliseconds. */
const MULTIKILL_GAP = 10_000;
const MULTIKILL = ["", "", "double", "triple", "quadra", "penta"];

/** The player's multikills: two or more of their kills, each within ten seconds of the one before. */
function multikills(t: PlayerTimeline): Part[] {
  const runs: number[][] = [];
  for (const e of t.events) {
    if (e.kind !== "kill") continue;
    const run = runs.at(-1);
    const last = run?.at(-1);
    if (run && last !== undefined && e.at - last <= MULTIKILL_GAP && run.length < 5) run.push(e.at);
    else runs.push([e.at]);
  }
  return runs.flatMap((run): Part[] =>
    run.length < 2 ? [] : [{ at: run[0] ?? 0, side: "ours", glyph: "sword", kills: run.length }],
  );
}

const WHO = { ours: "Your team", theirs: "The enemy" } as const;

function sentence(side: Side, parts: Part[]): string {
  const fought = parts.flatMap((part) => (part.glyph === "fight" ? [wonText(part.fight)] : []));
  if (side === "even") return `${fought.map((f) => f.replace(/^a/, "A")).join(". ")}.`;
  const names = (stolen: boolean) =>
    parts.flatMap((part) => ("name" in part && part.stolen === stolen ? [part.name] : []));
  const did = [
    ...fought,
    ...(names(false).length > 0 ? [`took ${listed(names(false))}`] : []),
    ...(names(true).length > 0 ? [`stole ${listed(names(true))}`] : []),
  ];
  const yours = parts.flatMap((part) => (part.glyph === "sword" ? [`You got a ${MULTIKILL[part.kills]} kill.`] : []));
  return [...(did.length > 0 ? [`${WHO[side]} ${did.join(", and ")}.`] : []), ...yours].join(" ");
}

function marks(t: PlayerTimeline, end: number): Mark[] {
  const parts: Part[] = fights(t.kills ?? []).map((fight) => ({
    at: fight.at,
    side: winner(fight),
    glyph: "fight",
    fight,
  }));
  for (const take of takes(t)) {
    parts.push({
      at: take.at,
      side: take.ours ? "ours" : "theirs",
      glyph: take.stolen ? "steal" : /soul/i.test(take.name) ? "soul" : take.glyph,
      name: take.name,
      stolen: take.stolen,
    });
  }
  parts.push(...multikills(t));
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
      told: sentence(first.side, group),
      label: label(group),
    };
  });
}

/**
 * The gold between the teams over one game with what either team did along it. Riot's record gives
 * the gold; a game known only from what it showed as it was played has the marks alone, over its
 * length. Null with neither. The last minute Riot counts is the game's end, not a whole one.
 */
export function goldGraph(t: PlayerTimeline): GoldGraph | null {
  const lead =
    t.gold_lead.length < 2
      ? []
      : t.gold_lead.map((gold, i): Point => [Math.min((i + 1) * 60, Math.max(t.duration, i * 60 + 1)), gold] as const);
  const end = lead.at(-1)?.[0] ?? t.duration;
  const found = end > 0 ? marks(t, end) : [];
  if (lead.length === 0 && found.length === 0) return null;
  return { lead: lead.length > 0 ? [[0, 0], ...lead] : [], end, marks: found };
}

/** The gold between the teams at one moment, in words. */
export const leadText = (gold: number) =>
  gold === 0 ? "Level" : `${gold > 0 ? WHO.ours : WHO.theirs} ${whole(Math.abs(gold))} gold ahead`;
