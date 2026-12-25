import { FIGHT_GAP, fightKills, fights, winner } from "./fights";
import { hasLanes } from "./modes";
import { verdict } from "./review";
import { SOUL_DRAGONS } from "./story";
import type {
  Cast,
  Death,
  GameMode,
  GameRecord,
  Item,
  LiveTrack,
  LiveView,
  Moment,
  Objective,
  Taken,
  TeamKill,
} from "./types";

/** Whose moment a line of the timeline is: the player's side, the enemy's, an item, or a fight neither side won. */
export type Tone = "ours" | "theirs" | "item" | "even";

/** What a line of the timeline shows beside its words. */
export type Mark =
  | { kind: "champion"; slug: string }
  | { kind: "item"; item: Item }
  | { kind: "objective"; objective: Objective }
  | { kind: "fight" }
  | { kind: "executed" };

/** One line of the live timeline. */
export interface Entry {
  /** Stable while the game runs, so a line stays put as newer ones come in above it. */
  key: string;
  at: number;
  tone: Tone;
  mark: Mark;
  text: string;
  /** Short calls beside the words: a multikill, an ace, a steal. */
  calls: string[];
  /**
   * Who was in it on each side, the player's team first, each by champion and whether they died in
   * it, once the game's players are known: a fight's fighters, a kill's killer and helpers against
   * the one killed, an objective's takers.
   */
  sides?: Sides;
}

/** The two sides of one line, the player's team first. */
export type Sides = [Fighter[], Fighter[]];

/** One champion in a line of the timeline. */
export interface Fighter {
  name: string;
  died: boolean;
  me: boolean;
}

/** Seconds between two voidgrubs one team took as one camp. */
const GRUBS_TOGETHER = 30;

/** How far apart the kill feed, in whole seconds, and the record of the same kill can be, in milliseconds. */
const SAME_KILL = 1_500;
/** How far apart the feed and the record of one objective can be, in seconds. */
const SAME_TAKE = 2;

/** The players `ids` name, in that order, as each side's fighters; `died` are the ones killed. */
function split(ids: number[], died: Set<number>, cast: Cast[], name: (slug: string) => string): Sides | undefined {
  const there = [...new Set(ids)].flatMap((id) => cast.find((c) => c.id === id) ?? []);
  const side = (ours: boolean) =>
    there.filter((c) => c.ours === ours).map((c) => ({ name: name(c.champion), died: died.has(c.id), me: c.me }));
  const found: Sides = [side(true), side(false)];
  return found[0].length + found[1].length > 0 ? found : undefined;
}

/**
 * Who was in one of the player's takedowns: the killer, then who helped, against the one killed,
 * from the kill of `victim` nearest `at` seconds that the player was in.
 */
function takedown(m: Moment, kills: TeamKill[], cast: Cast[], name: (slug: string) => string): Sides | undefined {
  if (m.kind === "objective") return undefined;
  const kill = kills.find(
    (k) =>
      k.ours &&
      k.mine &&
      Math.abs(k.at - m.at * 1000) <= SAME_KILL &&
      cast.find((c) => c.id === k.who[0])?.champion === m.victim,
  );
  if (!kill) return undefined;
  const [victim, ...takers] = kill.who;
  return split([...takers, ...(victim === undefined ? [] : [victim])], new Set([victim ?? -1]), cast, name);
}

/** Who took an objective: every player credited with one the same team took at that time, voidgrubs taken together as one. */
function takers(m: Moment, taken: Taken[], cast: Cast[], name: (slug: string) => string): Sides | undefined {
  if (m.kind !== "objective") return undefined;
  const from = m.at - (m.count - 1) * GRUBS_TOGETHER - SAME_TAKE;
  const who = taken.filter((t) => t.ours === m.ours && t.at >= from && t.at <= m.at + SAME_TAKE).flatMap((t) => t.who);
  return split(who, new Set(), cast, name);
}

/**
 * Who killed the player in one of their deaths, and who helped, against the player: from the kill
 * of the player nearest it. Nothing without the game's players, or for a death no champion dealt.
 */
export function fallen(game: GameRecord, death: Death, name: (slug: string) => string): Sides | undefined {
  const cast = game.cast;
  const me = cast?.find((c) => c.me);
  if (!cast || !me) return undefined;
  const kill = (game.team_kills ?? []).find(
    (k) => !k.ours && k.who[0] === me.id && Math.abs(k.at - death.at * 1000) <= SAME_KILL,
  );
  return kill && split(kill.who, new Set([me.id]), cast, name);
}

/** Who fought in the fight these kills made, by side: everyone in a kill, and who of them died. */
function sides(kills: TeamKill[], cast: Cast[], name: (slug: string) => string): Sides | undefined {
  const there = new Set(kills.flatMap((k) => k.who));
  return split(
    cast.filter((c) => there.has(c.id)).map((c) => c.id),
    new Set(kills.flatMap((k) => k.who[0] ?? [])),
    cast,
    name,
  );
}

const MULTIKILL: Record<number, string> = { 2: "Double kill", 3: "Triple kill", 4: "Quadra kill", 5: "Pentakill" };
/** How long after one kill a player's next still makes a multikill, in milliseconds; the game waits longer for the fifth. */
const MULTIKILL_GAP = 10_000;
const PENTA_GAP = 30_000;

/**
 * The multikills of everyone but the player, whose own are said on their kills: each run of one
 * player's kills, every one soon enough after the one before, as one line at its last kill with
 * who was in it.
 */
function multikills(kills: TeamKill[], cast: Cast[], name: (slug: string) => string): Entry[] {
  const runs: { killer: Cast; kills: TeamKill[] }[] = [];
  for (const kill of kills.toSorted((a, b) => a.at - b.at)) {
    const killer = cast.find((c) => c.id === kill.who[1]);
    if (!killer || killer.me || killer.ours !== kill.ours) continue;
    const run = runs.findLast((r) => r.killer === killer);
    const last = run?.kills.at(-1);
    const gap = run?.kills.length === 4 ? PENTA_GAP : MULTIKILL_GAP;
    if (run && last && run.kills.length < 5 && kill.at - last.at <= gap) run.kills.push(kill);
    else runs.push({ killer, kills: [kill] });
  }
  return runs.flatMap(({ killer, kills: run }): Entry[] => {
    const [call, last] = [MULTIKILL[run.length], run.at(-1)];
    if (!call || !last) return [];
    return [
      {
        key: `multikill ${killer.id} ${last.at}`,
        at: Math.floor(last.at / 1000),
        tone: killer.ours ? "ours" : "theirs",
        mark: { kind: "champion", slug: killer.champion },
        text: `${name(killer.champion)} got a ${call.toLowerCase()}`,
        calls: [],
        sides: sides(run, cast, name),
      },
    ];
  });
}

/** What was taken, as the timeline names it after Took or Lost. */
const TAKEN: Record<Objective, (count: number) => string> = {
  tower: () => "a tower",
  inhibitor: () => "an inhibitor",
  voidgrub: (count) => (count > 1 ? `${count} voidgrubs` : "a voidgrub"),
  herald: () => "the Herald",
  baron: () => "Baron",
  cloud_dragon: () => "Cloud Dragon",
  infernal_dragon: () => "Infernal Dragon",
  ocean_dragon: () => "Ocean Dragon",
  mountain_dragon: () => "Mountain Dragon",
  hextech_dragon: () => "Hextech Dragon",
  chemtech_dragon: () => "Chemtech Dragon",
  elder_dragon: () => "Elder Dragon",
  dragon: () => "a dragon",
};

/** The glyph each objective takes: structures their own, every epic monster one. */
export const OBJECTIVE_ICON: Record<Objective, "tower" | "inhibitor" | "monster"> = {
  tower: "tower",
  inhibitor: "inhibitor",
  voidgrub: "monster",
  herald: "monster",
  baron: "monster",
  cloud_dragon: "monster",
  infernal_dragon: "monster",
  ocean_dragon: "monster",
  mountain_dragon: "monster",
  hextech_dragon: "monster",
  chemtech_dragon: "monster",
  elder_dragon: "monster",
  dragon: "monster",
};

/** The soul each elemental dragon gives the team that takes its fourth; a dragon of no known element gives one unnamed. */
const SOUL: Partial<Record<Objective, string>> = {
  cloud_dragon: "Cloud Soul",
  infernal_dragon: "Infernal Soul",
  ocean_dragon: "Ocean Soul",
  mountain_dragon: "Mountain Soul",
  hextech_dragon: "Hextech Soul",
  chemtech_dragon: "Chemtech Soul",
  dragon: "Dragon Soul",
};

/** The dragons that gave a team its soul: the fourth elemental dragon each team took, by its place in the feed. */
function souls(feed: Moment[]): Set<Moment> {
  const taken = { ours: 0, theirs: 0 };
  return new Set(
    feed.filter(
      (m) => m.kind === "objective" && SOUL[m.objective] && ++taken[m.ours ? "ours" : "theirs"] === SOUL_DRAGONS,
    ),
  );
}

/** One line of the kill feed as a line of the timeline; `soul` when it is the dragon that gave its team the soul. */
function fromFeed(m: Moment, name: (slug: string) => string, soul: boolean): Entry {
  if (m.kind === "objective") {
    const what = TAKEN[m.objective](m.count);
    const took = m.stolen ? `Stole ${what}` : `Took ${what}`;
    // A steal reads as one from either side: what was theirs to take went to the other team.
    const lost = m.stolen ? `${what.replace(/^./, (first) => first.toUpperCase())} stolen` : `Lost ${what}`;
    return {
      key: `${m.objective} ${m.at} ${m.ours}`,
      at: m.at,
      tone: m.ours ? "ours" : "theirs",
      mark: { kind: "objective", objective: m.objective },
      text: m.ours ? took : lost,
      calls: soul ? [SOUL[m.objective] ?? ""] : [],
    };
  }
  const multikill = m.kind === "kill" ? MULTIKILL[m.streak] : undefined;
  return {
    key: `${m.kind} ${m.at} ${m.victim}`,
    at: m.at,
    tone: "ours",
    mark: { kind: "champion", slug: m.victim },
    text: m.kind === "kill" ? `Killed ${name(m.victim)}` : `Assist on ${name(m.victim)}`,
    calls: [...(multikill ? [multikill] : []), ...(m.kind === "kill" && m.ace ? ["Ace"] : [])],
  };
}

const FOUGHT = { ours: "Won a fight", theirs: "Lost a fight", even: "Fight" } as const;

/**
 * The fights that are over by `until` seconds, each at its last kill with the kills of each side,
 * the player's first. A fight is over once nobody has died for as long as a fight waits for its
 * next kill, so its line comes that long after it ends. A game without lanes is one long fight and
 * gets none.
 */
function fought(
  kills: TeamKill[],
  mode: GameMode | undefined,
  until: number,
  told?: { cast: Cast[]; name: (slug: string) => string },
): Entry[] {
  if (!hasLanes(mode)) return [];
  const groups = fightKills(kills);
  return fights(kills)
    .map((fight, i) => ({ fight, group: groups[i] ?? [] }))
    .filter(({ fight }) => fight.end + FIGHT_GAP < until * 1000)
    .map(({ fight, group }) => ({
      key: `fight ${fight.at}`,
      at: Math.floor(fight.end / 1000),
      tone: winner(fight),
      mark: { kind: "fight" },
      text: `${FOUGHT[winner(fight)]} ${fight.ours} for ${fight.theirs}`,
      calls: [],
      sides: told ? sides(group, told.cast, told.name) : undefined,
    }));
}

/**
 * The game so far as one timeline, newest first: the player's kills, assists and deaths, every
 * objective with the side that took it, a steal said as one and the dragon that gave a soul named for
 * it, each fight once it is over, each item they finished, and
 * each enemy's power spikes. Lines of the same second come latest first too.
 */
export function timeline(view: LiveView, name: (slug: string) => string): Entry[] {
  const given = souls(view.feed);
  const feed = view.feed.map((m) => fromFeed(m, name, given.has(m)));
  const deaths = view.deaths.map(
    (d): Entry => ({
      key: `death ${d.at}`,
      at: d.at,
      tone: "theirs",
      mark: d.killer ? { kind: "champion", slug: d.killer } : { kind: "executed" },
      text: d.killer ? `Killed by ${name(d.killer)}` : "Executed",
      // Why, beside who: a death nobody dealt says so already.
      calls: d.killer ? [verdict(d, name)?.reason ?? []].flat() : [],
    }),
  );
  const built = view.built.map(
    (b): Entry => ({
      key: `built ${b.at} ${b.item.id}`,
      at: b.at,
      tone: "item",
      mark: { kind: "item", item: b.item },
      text: `Built ${b.item.name}`,
      calls: [],
    }),
  );
  const spikes = (view.spikes ?? []).map(
    (s): Entry => ({
      key: `spike ${s.at} ${s.champion} ${s.item?.id ?? s.level}`,
      at: s.at,
      tone: "theirs",
      mark: { kind: "champion", slug: s.champion },
      text: s.item ? `${name(s.champion)} built ${s.item.name}` : `${name(s.champion)} reached level ${s.level}`,
      calls: s.item ? [] : [s.level === 6 ? "Ultimate" : "Ultimate up"],
    }),
  );
  return [...feed, ...fought(view.kills, view.mode, view.at), ...deaths, ...built, ...spikes]
    .map((e, order) => ({ e, order }))
    .toSorted((a, b) => b.e.at - a.e.at || b.order - a.order)
    .map(({ e }) => e);
}

/** The feed with the voidgrubs one team took one after another as one line, counted. */
function grubsTogether(feed: Moment[]): Moment[] {
  const out: Moment[] = [];
  for (const m of feed) {
    const last = out.at(-1);
    const same =
      m.kind === "objective" &&
      m.objective === "voidgrub" &&
      last?.kind === "objective" &&
      last.objective === "voidgrub" &&
      last.ours === m.ours &&
      m.at - last.at <= GRUBS_TOGETHER;
    if (same) out[out.length - 1] = { ...last, at: m.at, count: last.count + m.count };
    else out.push(m);
  }
  return out;
}

/**
 * What a finished game kept of its timeline beside the player's deaths, oldest first: their kills
 * and assists, every objective with the side that took it, and each fight, each with who was in it
 * on either side once the game's players are known, and with them every other player's multikills.
 * An ace is said on the fight it ended, or on a line of its own, unless the player's own kill
 * says it already. Empty for a game recorded before Crit kept its kill feed.
 */
export function kept(game: GameRecord, name: (slug: string) => string): Entry[] {
  const feed = grubsTogether(game.feed ?? []);
  const given = souls(feed);
  const [kills, cast, taken] = [game.team_kills ?? [], game.cast, game.taken ?? []];
  const lines: Entry[] = [
    ...feed.map((m) => ({
      ...fromFeed(m, name, given.has(m)),
      sides: cast ? (takedown(m, kills, cast, name) ?? takers(m, taken, cast, name)) : undefined,
    })),
    ...fought(kills, game.mode, Number.POSITIVE_INFINITY, cast ? { cast, name } : undefined),
    ...(cast ? multikills(kills, cast, name) : []),
  ];
  for (const ace of game.aces ?? []) {
    if (feed.some((m) => m.kind === "kill" && m.ace && Math.abs(m.at - ace.at) <= 1)) continue;
    const [at, call] = [ace.at * 1000, ace.ours ? "Ace" : "Aced"];
    const fight = fights(kills).find((f) => f.at - SAME_KILL <= at && at <= f.end + SAME_KILL);
    const ended = fight && lines.find((line) => line.key === `fight ${fight.at}`);
    if (ended) ended.calls = [...ended.calls, call];
    else
      lines.push({
        key: `ace ${ace.at}`,
        at: ace.at,
        tone: ace.ours ? "ours" : "theirs",
        mark: { kind: "fight" },
        text: call,
        calls: [],
      });
  }
  return lines.toSorted((a, b) => a.at - b.at);
}

/** A number now against the middle of players now, when the benchmark reaches this moment. */
export interface Against {
  you: number;
  usual: number | null;
  standing: LiveTrack["standing"];
}

/** Where a track stands now; null before its first minute. */
export function against(track: LiveTrack): Against | null {
  const now = track.you.at(-1);
  if (!now) return null;
  const usual = track.usual.at(-1);
  return { you: now.value, usual: usual?.at === now.at ? usual.value : null, standing: track.standing };
}
