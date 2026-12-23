import type { GameRecord, Objective, PlayerTimeline, TimelineEvent } from "./types";

/** How far apart the game's own telling of a monster's death and Riot's record of it can be, in milliseconds. */
const SAME_MONSTER = 10_000;

/** What the kill feed took, as Riot's record names monsters and dragons. */
const MONSTER: Partial<Record<Objective, { monster: string; dragon: string | null }>> = {
  voidgrub: { monster: "HORDE", dragon: null },
  herald: { monster: "RIFTHERALD", dragon: null },
  baron: { monster: "BARON_NASHOR", dragon: null },
  cloud_dragon: { monster: "DRAGON", dragon: "AIR_DRAGON" },
  infernal_dragon: { monster: "DRAGON", dragon: "FIRE_DRAGON" },
  ocean_dragon: { monster: "DRAGON", dragon: "WATER_DRAGON" },
  mountain_dragon: { monster: "DRAGON", dragon: "EARTH_DRAGON" },
  hextech_dragon: { monster: "DRAGON", dragon: "HEXTECH_DRAGON" },
  chemtech_dragon: { monster: "DRAGON", dragon: "CHEMTECH_DRAGON" },
  elder_dragon: { monster: "DRAGON", dragon: "ELDER_DRAGON" },
  dragon: { monster: "DRAGON", dragon: null },
};

/** The kill feed a game left, as the events of Riot's record. */
function events(game: GameRecord): TimelineEvent[] {
  const feed = (game.feed ?? []).flatMap((m): TimelineEvent[] => {
    const at = m.at * 1000;
    if (m.kind !== "objective") return [{ kind: m.kind, at, x: 0, y: 0 }];
    const monster = MONSTER[m.objective];
    if (!monster) return [{ kind: "building", at, ours: m.ours, inhibitor: m.objective === "inhibitor" }];
    // Voidgrubs one team took together are one line of the feed.
    return Array.from({ length: m.count }, () => ({ kind: "monster", at, ...monster, ours: m.ours, stolen: m.stolen }));
  });
  const deaths = game.deaths.map((d): TimelineEvent => ({ kind: "death", at: d.at * 1000, x: 0, y: 0, killer: null }));
  return [...feed, ...deaths].sort((a, b) => a.at - b.at);
}

/** What each thing a team took is worth to it in gold, about. */
const KILL = 300;
const BUILDING = 550;
const INHIBITOR = 250;
const TAKEN: Record<string, number> = { BARON_NASHOR: 1500, RIFTHERALD: 300, DRAGON: 150, HORDE: 60 };

/** Numbers from zero to one that are the same every time for one game. */
function seeded(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/**
 * The gold between the teams each minute, drawn from what the game showed: every kill, building
 * and monster moves it toward the team that took it, and the farm between them drifts toward the
 * team that won.
 */
function drawnGold(game: GameRecord, found: TimelineEvent[]): number[] {
  const side = (ours: boolean) => (ours ? 1 : -1);
  const kills =
    game.team_kills?.map((k) => ({ at: k.at, gold: side(k.ours) * KILL })) ??
    found.flatMap((e) =>
      e.kind === "kill" ? [{ at: e.at, gold: KILL }] : e.kind === "death" ? [{ at: e.at, gold: -KILL }] : [],
    );
  const taken = found.flatMap((e) =>
    e.kind === "building"
      ? [{ at: e.at, gold: side(e.ours) * (e.inhibitor ? INHIBITOR : BUILDING) }]
      : e.kind === "monster"
        ? [{ at: e.at, gold: side(e.ours) * (TAKEN[e.monster] ?? 0) }]
        : [],
  );
  const moves = [...kills, ...taken];
  const next = seeded(game.ended_at);
  const toward = game.won === null ? 0 : side(game.won) * 45;
  let farm = 0;
  return Array.from({ length: Math.ceil(game.seconds / 60) }, (_, i) => {
    farm += toward + (next() - 0.5) * 260;
    const until = (i + 1) * 60_000;
    return Math.round(farm + moves.reduce((sum, m) => (m.at <= until ? sum + m.gold : sum), 0));
  });
}

/**
 * A game as its story reads one, from what it showed as it was played: every kill, the player's
 * takedowns and deaths, and each objective with who took it and whether it was stolen. It has no
 * lane. Its gold is what the client's match history gave the game, or with `gold` and none kept,
 * drawn from those. Null for a game with none of them: one recorded before Crit kept its kills
 * and its feed, with no gold kept and none asked for.
 */
export function recorded(game: GameRecord, gold = false): PlayerTimeline | null {
  if (!gold && game.feed === null && game.team_kills === null && game.gold_lead === null) return null;
  const found = events(game);
  return {
    match_id: "",
    champion: 0,
    role: game.role,
    win: game.won ?? false,
    duration: game.seconds,
    runes: [],
    me: [],
    opponent: [],
    gold_lead: game.gold_lead ?? (gold ? drawnGold(game, found) : []),
    events: found,
    kills: game.team_kills,
    badges: null,
  };
}

/**
 * Riot's record of a game with its steals marked from what Crit saw in it: the record gives each
 * player a count of steals, never which monster or when.
 */
export function withSteals(t: PlayerTimeline, game: GameRecord): PlayerTimeline {
  const stolen = events(game).filter((e) => e.kind === "monster" && e.stolen);
  if (stolen.length === 0) return t;
  const was = (e: TimelineEvent) =>
    e.kind === "monster" &&
    stolen.some(
      (s) =>
        s.kind === "monster" && s.ours === e.ours && s.monster === e.monster && Math.abs(s.at - e.at) <= SAME_MONSTER,
    );
  return { ...t, events: t.events.map((e) => (e.kind === "monster" && was(e) ? { ...e, stolen: true } : e)) };
}
