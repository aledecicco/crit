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

/**
 * A game as its story reads one, from what it showed as it was played: every kill, the player's
 * takedowns and deaths, and each objective with who took it and whether it was stolen. It has no
 * gold and no lane. Null for a game recorded before Crit kept its kills and its feed.
 */
export function recorded(game: GameRecord): PlayerTimeline | null {
  if (game.feed === null && game.team_kills === null) return null;
  return {
    match_id: "",
    champion: 0,
    role: game.role,
    win: game.won ?? false,
    duration: game.seconds,
    runes: [],
    me: [],
    opponent: [],
    gold_lead: [],
    events: events(game),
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
