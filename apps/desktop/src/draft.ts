import { winInterval } from "./tier";
import type { ChampionId, ChampSelect, Matchups, Role, StatsSnapshot } from "./types";

/** Suggestions shown at once: a choice, never a single forced pick. */
export const SUGGESTIONS = 5;
/** A champion's win rate in a role is shown, and ranks it, once it rests on this many games there. */
export const MIN_ROLE_GAMES = 100;
/**
 * How many even games a record of the player's own is blended with before it ranks a pick, so one
 * win on a champion does not put it over the one they win most of fifty games on.
 */
export const OWN_WEIGHT = 10;
/** What playing nothing else in the role is worth to a pick, as win rate; a champion gets its share of their games there. */
export const FREQUENT = 0.1;
/** The player's games in the role that count for a pick: their latest, so a champion they dropped long ago fades. */
export const RECENT_GAMES = 100;
/** Their record on a champion against one enemy moves a pick once it rests on this many games. */
export const MIN_OWN_VERSUS = 3;
/** The most their records against the enemies shown move a pick, either way. */
export const VERSUS_CAP = 0.05;
/** A record with a teammate or against an enemy is told as a reason once it rests on this many games. */
export const MIN_PAIR_GAMES = 100;
/** How far from the champion's usual win rate a record must stand to be named. */
export const REASON_EDGE = 0.01;

/** A record in games with or against one other champion. */
export interface Versus {
  champion: ChampionId;
  games: number;
  wins: number;
}

/** One finished game of the player's in the role, the newest first in a list of them. */
export interface OwnGame {
  champion: ChampionId;
  won: boolean;
  /** The enemy team's champions, as far as the game kept them. */
  enemies: ChampionId[];
}

export interface Suggestion {
  champion: ChampionId;
  /** The player's finished games on the champion in the role: none on one that fills the list. */
  games: number;
  wins: number;
  /** Their record on it against each enemy the draft shows that they met on it, most met first. */
  versus: Versus[];
  /** The champion's record in the role this patch, anyone's games; `null` on too few for a win rate. */
  role: { games: number; wins: number } | null;
}

/** The role the player was assigned. `null` in modes without roles. */
export const myRole = (select: ChampSelect): Role | null => select.allies.find((p) => p.is_me)?.position ?? null;

/** Champions nobody else can be suggested: banned, or picked by anyone but the player. */
export function unavailable(select: ChampSelect): Set<ChampionId> {
  const picked = [...select.allies.filter((p) => !p.is_me), ...select.enemies].flatMap((p) =>
    p.champion === null ? [] : [p.champion],
  );
  return new Set([...select.ally_bans, ...select.enemy_bans, ...picked]);
}

/** The role a champion is played in most this patch. */
export function mainRole(snapshot: StatsSnapshot, champion: ChampionId): Role | null {
  const rows = snapshot.rows.filter((r) => r.champion === champion);
  return (
    rows.reduce<(typeof rows)[number] | null>((best, r) => (best && best.games >= r.games ? best : r), null)?.role ??
    null
  );
}

/**
 * The enemy most likely to lane against the player. Ranked hides enemy roles, so each enemy
 * pick is placed in the role it is played in most, and among several in the player's role the
 * most played there wins.
 */
export function likelyOpponent(select: ChampSelect, role: Role, snapshot: StatsSnapshot): ChampionId | null {
  const games = (champion: ChampionId) =>
    snapshot.rows.find((r) => r.champion === champion && r.role === role)?.games ?? 0;
  const candidates = select.enemies.flatMap((p) => {
    if (p.champion === null) return [];
    const position = p.position ?? mainRole(snapshot, p.champion);
    return position === role ? [p.champion] : [];
  });
  return candidates.sort((a, b) => games(b) - games(a))[0] ?? null;
}

/**
 * Up to five picks. The player's own champions come first: the ones they have finished a game on
 * in the role (`mine`), ranked by their own record there. A champion's win rate, blended with
 * `OWN_WEIGHT` even games, starts it; the share of their games in the role that are on it adds up to
 * `FREQUENT`; and their record on it against each enemy the draft shows, from `MIN_OWN_VERSUS` games,
 * moves it, blended the same way, by `VERSUS_CAP` at most. Only their latest `RECENT_GAMES` there
 * count. When those are fewer than five, the role's champions fill the list: the best proven win rate
 * this patch first, then, on a patch with too few games, the most played of those whose main role
 * it is. Leaves out what is banned or picked by someone else.
 */
export function suggest(select: ChampSelect, snapshot: StatsSnapshot, finished: OwnGame[] = []): Suggestion[] {
  const role = myRole(select);
  if (role === null) return [];
  const blocked = unavailable(select);
  const mine = finished.slice(0, RECENT_GAMES);
  const shown = select.enemies.flatMap((p) => (p.champion === null ? [] : [p.champion]));
  const rows = snapshot.rows.filter((r) => r.role === role && !blocked.has(r.champion));
  const proven = (champion: ChampionId) => {
    const row = rows.find((r) => r.champion === champion);
    return row && row.games >= MIN_ROLE_GAMES ? { games: row.games, wins: row.wins } : null;
  };
  const record = (games: OwnGame[]) => ({ games: games.length, wins: games.filter((g) => g.won).length });
  const own = [...new Set(mine.map((g) => g.champion))]
    .filter((champion) => !blocked.has(champion))
    .map((champion) => {
      const games = mine.filter((g) => g.champion === champion);
      const { wins } = record(games);
      const usual = (wins + OWN_WEIGHT / 2) / (games.length + OWN_WEIGHT);
      const versus = shown
        .map((enemy): Versus => ({ champion: enemy, ...record(games.filter((g) => g.enemies.includes(enemy))) }))
        .filter((v) => v.games > 0)
        .sort((a, b) => b.games - a.games);
      const moved = versus
        .filter((v) => v.games >= MIN_OWN_VERSUS)
        .reduce((sum, v) => sum + (v.wins + OWN_WEIGHT * usual) / (v.games + OWN_WEIGHT) - usual, 0);
      const lift = Math.max(-VERSUS_CAP, Math.min(VERSUS_CAP, moved));
      const pick: Suggestion = { champion, games: games.length, wins, versus, role: proven(champion) };
      return { pick, score: usual + (FREQUENT * games.length) / mine.length + lift };
    })
    .sort((a, b) => b.score - a.score || b.pick.games - a.pick.games)
    .map((scored) => scored.pick);
  const fill = (champion: ChampionId): Suggestion => ({
    champion,
    games: 0,
    wins: 0,
    versus: [],
    role: proven(champion),
  });
  const others = rows.filter((r) => own.every((pick) => pick.champion !== r.champion));
  const strongest = others
    .filter((r) => r.games >= MIN_ROLE_GAMES)
    .map((r) => ({ champion: r.champion, low: winInterval(r.wins, r.games)[0] }))
    .sort((a, b) => b.low - a.low);
  const played = others
    .filter((r) => r.games < MIN_ROLE_GAMES && mainRole(snapshot, r.champion) === role)
    .sort((a, b) => b.games - a.games);
  return [...own, ...[...strongest, ...played].map((r) => fill(r.champion))].slice(0, SUGGESTIONS);
}

/** A record stands apart from the champion's usual win rate once it is this far from it. */
export const APART = 0.02;

/** One champion of the draft, as the player's champion fares in games with or against it. */
export interface DraftRecord extends Versus {
  side: "enemy" | "ally";
  /** The likely lane opponent, told by the record in lane. */
  lane: boolean;
  /** Its win rate here less its usual one in the role; null while the role has too few games for one. */
  edge: number | null;
}

/** How the champion the player shows fares in this draft. */
export interface PickRead {
  /** Its win rate in the role this patch; null on too few games. */
  usual: number | null;
  /** The enemies the draft shows, then the teammates, each in the draft's order. */
  records: DraftRecord[];
  /** The enemy it wins the least against, when that is under its usual win rate. */
  hardest: ChampionId | null;
  /** The teammate it wins the most with, when that is over its usual win rate. */
  best: ChampionId | null;
}

/**
 * What ranked games this patch say about the champion the player shows, against each enemy the
 * draft shows and with each teammate: `records` are the champion's own, as the server keeps them.
 * A record counts from `MIN_PAIR_GAMES`. The likely lane opponent is told by the record in lane.
 */
export function readPick(
  select: ChampSelect,
  role: Role,
  snapshot: StatsSnapshot,
  mine: ChampionId,
  records: Matchups | null,
): PickRead {
  const row = snapshot.rows.find((r) => r.champion === mine && r.role === role);
  const usual = row && row.games >= MIN_ROLE_GAMES ? row.wins / row.games : null;
  const opponent = likelyOpponent(select, role, snapshot);
  const told = (
    side: "enemy" | "ally",
    lane: boolean,
    r: { games: number; wins: number } | undefined,
    id: ChampionId,
  ) =>
    r && r.games >= MIN_PAIR_GAMES
      ? [
          {
            champion: id,
            games: r.games,
            wins: r.wins,
            side,
            lane,
            edge: usual === null ? null : r.wins / r.games - usual,
          },
        ]
      : [];
  const enemies = select.enemies.flatMap((p): DraftRecord[] => {
    if (p.champion === null) return [];
    const id = p.champion;
    const inLane =
      id === opponent
        ? told(
            "enemy",
            true,
            records?.opponents.find((m) => m.opponent === id),
            id,
          )
        : [];
    return inLane.length > 0
      ? inLane
      : told(
          "enemy",
          false,
          records?.enemies?.find((m) => m.champion === id),
          id,
        );
  });
  const allies = select.allies.flatMap((p): DraftRecord[] => {
    if (p.is_me || p.champion === null) return [];
    const id = p.champion;
    return told(
      "ally",
      false,
      records?.allies?.find((m) => m.champion === id),
      id,
    );
  });
  const rate = (r: DraftRecord) => r.wins / r.games;
  const least = enemies.toSorted((a, b) => rate(a) - rate(b))[0];
  const most = allies.toSorted((a, b) => rate(b) - rate(a))[0];
  return {
    usual,
    records: [...enemies, ...allies],
    hardest: least && least.edge !== null && least.edge <= -REASON_EDGE ? least.champion : null,
    best: most && most.edge !== null && most.edge >= REASON_EDGE ? most.champion : null,
  };
}

/** A champion seen in fewer than this share of games is rarely worth a ban, however strong. */
export const BAN_MIN_PICK_RATE = 0.01;

/** A champion is the player's usual ban once they banned it this many times lately. */
export const USUAL_BAN_TIMES = 2;
/** A lane opponent is worth a ban once the player lost to it this many times, and more often than they beat it. */
export const LOSING_GAMES = 2;

/** A lane opponent is worth a ban when the champion the player plans wins this much less against it than usual. */
export const COUNTER_GAP = 0.02;
/** Counters to the planned champion named at once, so the lane's own numbers keep a place. */
export const COUNTERS = 2;

/**
 * Why a ban is suggested: the player's own habit, their own record against it, the record of the
 * champion they plan to play against it in lane, or the lane's numbers.
 */
export type BanReason =
  | { kind: "usual"; times: number }
  | { kind: "record"; wins: number; losses: number }
  | { kind: "counter"; mine: ChampionId; games: number; wins: number }
  | { kind: "lane" };

export interface Ban {
  champion: ChampionId;
  reason: BanReason;
}

/** What the player's own games say about bans. */
export interface OwnBans {
  /** The champions they banned lately, oldest first. */
  banned: ChampionId[];
  /** Their finished games in this lane, by the lane opponent's champion. */
  against: { champion: ChampionId; won: boolean }[];
}

/**
 * Up to five bans, the player's own first: the champions they ban most lately, then the lane
 * opponents they lose to more than they beat, most lost to first. Then, once they show the champion
 * they plan to play, up to two lane opponents it wins the least against this patch (`planned`, its
 * records in lane), each on `MIN_PAIR_GAMES` and `COUNTER_GAP` under its usual win rate. The lane's numbers fill the rest:
 * the champions with the best proven win rate there this patch (the low end of the interval, so a
 * small sample does not win), among those played often enough to meet, then the lane's most banned
 * champions while the patch has too few games to prove five. Leaves out what is banned or picked,
 * what teammates hover to ban, and what the team plans to play. The ban the player hovers themself
 * stays: it is most often their usual one, and hovering it is no reason to stop naming it.
 */
export function banSuggestions(
  select: ChampSelect,
  snapshot: StatsSnapshot,
  own: OwnBans = { banned: [], against: [] },
  planned: Matchups | null = null,
): Ban[] {
  const role = myRole(select);
  if (role === null) return [];
  const taken = new Set([
    ...unavailable(select),
    ...select.allies.flatMap((p) => [p.champion, p.is_me ? null : p.banning]),
    ...select.enemies.map((p) => p.banning),
  ]);
  const times = new Map<ChampionId, number>();
  for (const champion of own.banned) times.set(champion, (times.get(champion) ?? 0) + 1);
  const usual: Ban[] = [...times]
    .filter(([, n]) => n >= USUAL_BAN_TIMES)
    // The most banned first, and of two banned as often, the one banned last.
    .sort(([a, n], [b, m]) => m - n || own.banned.lastIndexOf(b) - own.banned.lastIndexOf(a))
    .map(([champion, n]): Ban => ({ champion, reason: { kind: "usual", times: n } }));
  const records = new Map<ChampionId, { wins: number; losses: number }>();
  for (const game of own.against) {
    const record = records.get(game.champion) ?? { wins: 0, losses: 0 };
    records.set(game.champion, {
      wins: record.wins + Number(game.won),
      losses: record.losses + Number(!game.won),
    });
  }
  const losing: Ban[] = [...records]
    .filter(([, r]) => r.losses >= LOSING_GAMES && r.losses > r.wins)
    .sort(([, a], [, b]) => b.losses - b.wins - (a.losses - a.wins) || b.losses - a.losses)
    .map(([champion, r]): Ban => ({ champion, reason: { kind: "record", ...r } }));
  const mine = select.allies.find((p) => p.is_me)?.champion ?? null;
  const usualRate = snapshot.rows.find((r) => r.champion === mine && r.role === role);
  const counters: Ban[] =
    planned && mine !== null && planned.champion === mine && usualRate && usualRate.games >= MIN_ROLE_GAMES
      ? planned.opponents
          .filter(
            (m) => m.games >= MIN_PAIR_GAMES && m.wins / m.games <= usualRate.wins / usualRate.games - COUNTER_GAP,
          )
          .sort((a, b) => a.wins / a.games - b.wins / b.games)
          .slice(0, COUNTERS)
          .map((m): Ban => ({ champion: m.opponent, reason: { kind: "counter", mine, games: m.games, wins: m.wins } }))
      : [];
  const lane = snapshot.rows.filter((r) => r.role === role && !taken.has(r.champion));
  const proven = lane
    .filter((r) => r.games >= MIN_ROLE_GAMES && r.games / snapshot.total_matches >= BAN_MIN_PICK_RATE)
    .map((r) => ({ champion: r.champion, low: winInterval(r.wins, r.games)[0] }))
    .sort((a, b) => b.low - a.low)
    .map((r) => r.champion);
  const banned = new Map(snapshot.bans);
  const bans = (champion: ChampionId) => banned.get(champion) ?? 0;
  const popular = lane
    .map((r) => r.champion)
    .filter((c) => !proven.includes(c) && bans(c) > 0 && mainRole(snapshot, c) === role)
    .sort((a, b) => bans(b) - bans(a));
  const fill: Ban[] = [...proven, ...popular].map((champion): Ban => ({ champion, reason: { kind: "lane" } }));
  const seen = new Set<ChampionId>();
  return [...usual, ...losing, ...counters, ...fill]
    .filter((b) => !taken.has(b.champion) && !seen.has(b.champion) && seen.add(b.champion).size > 0)
    .slice(0, SUGGESTIONS);
}

/** The champion the player has selected but not locked, and the one a ban last took from them. */
export interface Selection {
  selected: ChampionId | null;
  banned: ChampionId | null;
}

/**
 * Follows the player's selection through champion select, one update after the other: when a ban
 * lands on the champion they had planned or hovered, it becomes `banned` until they select another.
 */
export function followSelection(before: Selection | undefined, select: ChampSelect): Selection {
  const bans = [...select.ally_bans, ...select.enemy_bans];
  const me = select.allies.find((p) => p.is_me);
  const now = me && me.pick !== "locked" ? me.champion : null;
  const taken = before?.selected != null && bans.includes(before.selected) ? before.selected : null;
  const banned = taken ?? before?.banned ?? null;
  // The client may keep showing the banned champion as the player's; only a new one replaces it.
  if (banned !== null && (now === null || now === banned) && me?.pick !== "locked") return { selected: null, banned };
  return { selected: now !== null && !bans.includes(now) ? now : null, banned: null };
}
