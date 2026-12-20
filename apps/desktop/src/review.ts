import type { Damage } from "./comp";
import { whole } from "./format";
import type { Place } from "./place";
import type { Death } from "./types";

/** Gold that buys a component or more, carried into a fight instead of onto the champion. */
export const UNSPENT_GOLD = 1300;
/** Levels behind the killer that make a fight hard to win. */
export const LEVEL_GAP = 2;

export type Cause = "teamdown" | "outnumbered" | "levels" | "fed" | "unspent" | "resist" | "duel" | "structure";
/** Seconds into the game from which a champion can be expected to have bought a resist it needs. */
export const RESIST_FROM = 10 * 60;
/** Points of resist over what a champion has by its level alone that an item of it gives, at the least. */
const BOUGHT = 12;

/** What surrounds a death beyond the scoreboard's own numbers, where the reader has it. */
export interface Around {
  /** Where on the map it was, from Riot's record of the game. */
  place?: Place | null;
  /** The type most of the damage of those credited is, when it leans one way. */
  lean?: Damage | null;
}

/**
 * The resist the player lacked against the damage that killed them: the points they had of it,
 * when those credited deal mostly that type and the player had no more than a champion of their
 * level has without an item of it. Null early on, and when the resist was not recorded.
 */
function unprotected(death: Death, lean: Damage | null | undefined): { kind: Damage; points: number } | null {
  if (!lean || death.at < RESIST_FROM) return null;
  const points = lean === "magic" ? death.magic_resist : death.armor;
  // The most a champion has by level alone: 32 magic resist growing 2.05 a level, 38 armor growing 5.2.
  const base = lean === "magic" ? 32 + 2.05 * (death.level - 1) : 38 + 5.2 * (death.level - 1);
  return points !== null && points !== undefined && points <= base + BOUGHT ? { kind: lean, points } : null;
}
const RESIST: Record<Damage, string> = { magic: "magic resist", physical: "armor" };
/** Teammates dead at once that leave a fight not worth taking. */
export const TEAM_DOWN = 2;
/** Kills, and kills over deaths, from which a killer is ahead enough to say so. */
export const FED_KILLS = 5;
export const FED_LEAD = 4;
/** Seconds into the game before which a lost fight is an early one. */
export const EARLY = 5 * 60;

/** The killer's score when it shows them well ahead: their kills and deaths. */
const fed = (death: Death): [number, number] | null => {
  const [kills, deaths] = death.killer_score ?? [0, 0];
  return kills >= FED_KILLS && kills - deaths >= FED_LEAD ? [kills, deaths] : null;
};

/**
 * What surrounded a death, most telling first. Each is a fact the scoreboard showed at the time,
 * not a guess at what the player should have done.
 */
export function causes(death: Death, name: (slug: string) => string): { cause: Cause; text: string }[] {
  const found: { cause: Cause; text: string }[] = [];
  const down = death.allies_dead ?? 0;
  if (down >= TEAM_DOWN && death.enemies >= 1)
    found.push({ cause: "teamdown", text: `${down} of your team were dead` });
  if (death.enemies >= 2) found.push({ cause: "outnumbered", text: `${death.enemies} enemies on you` });
  if (death.killer_level !== null && death.killer && death.killer_level - death.level >= LEVEL_GAP) {
    found.push({
      cause: "levels",
      text: `${name(death.killer)} was ${death.killer_level - death.level} levels up`,
    });
  }
  const ahead = fed(death);
  if (ahead && death.killer) found.push({ cause: "fed", text: `${name(death.killer)} was ${ahead[0]}/${ahead[1]}` });
  if (death.unspent_gold >= UNSPENT_GOLD) {
    found.push({ cause: "unspent", text: `${whole(death.unspent_gold)} gold unspent` });
  }
  if (death.enemies === 1 && death.killer) found.push({ cause: "duel", text: `Lost a duel to ${name(death.killer)}` });
  if (!death.killer && death.enemies === 0) found.push({ cause: "structure", text: "Killed by a turret or monster" });
  return found;
}

/** Why the player died, in a few words: a fact of the death, never what they should have done. */
export interface Verdict {
  cause: Cause;
  reason: string;
}

/**
 * The one reason a death is put down to, the most telling of its `causes`, said from what the
 * scoreboard showed at the time and, where the reader has them, where it happened and the type of
 * the damage. It states what was so and leaves what to do about it to the player. Null for a death
 * nothing explains.
 */
export function verdict(death: Death, name: (slug: string) => string, around: Around = {}): Verdict | null {
  const place = around.place ?? null;
  const found = reasoned(death, name, around.lean);
  // On their ground, outnumbered or alone, where it happened is the reason.
  if (found && place && place !== "river" && (found.cause === "outnumbered" || found.cause === "duel")) {
    const where = place === "jungle" ? "in their jungle" : "under their turrets";
    return { ...found, reason: `${found.cause === "outnumbered" ? "Caught" : "Alone"} ${where}` };
  }
  return found;
}

function reasoned(death: Death, name: (slug: string) => string, lean: Damage | null | undefined): Verdict | null {
  const killer = death.killer ? name(death.killer) : null;
  const gap = death.killer_level === null ? 0 : death.killer_level - death.level;
  const levels = (n: number) => (n === 1 ? "a level" : `${n} levels`);
  const down = death.allies_dead ?? 0;
  if (down >= TEAM_DOWN && death.enemies >= 1) return { cause: "teamdown", reason: `${down} of your team down` };
  if (death.enemies >= 2) return { cause: "outnumbered", reason: `Caught by ${death.enemies}` };
  if (killer && gap >= LEVEL_GAP) return { cause: "levels", reason: `${levels(gap)} down` };
  const ahead = fed(death);
  if (killer && ahead) return { cause: "fed", reason: `${killer} was ${ahead[0]}/${ahead[1]}` };
  if (death.unspent_gold >= UNSPENT_GOLD) {
    return { cause: "unspent", reason: `${whole(death.unspent_gold)} gold unspent` };
  }
  const bare = unprotected(death, lean);
  if (bare) return { cause: "resist", reason: `${bare.points} ${RESIST[bare.kind]}` };
  if (death.enemies === 1 && killer) {
    // A duel is read by the levels it was fought at, and as an early one before 5:00.
    const reason =
      gap >= 1
        ? "Lost the duel a level down"
        : gap <= -1
          ? `Lost the duel ${levels(-gap)} up`
          : death.at < EARLY
            ? "Lost an early duel"
            : "Lost the duel";
    return { cause: "duel", reason };
  }
  if (!death.killer && death.enemies === 0) return { cause: "structure", reason: "Turret or monster" };
  return null;
}

/** The cause behind most of a game's deaths, when it is behind at least two. */
export function pattern(deaths: Death[]): { cause: Cause; count: number } | null {
  const counts = new Map<Cause, number>();
  for (const death of deaths) {
    for (const { cause } of causes(death, (slug) => slug)) counts.set(cause, (counts.get(cause) ?? 0) + 1);
  }
  const [top] = [...counts].sort((a, b) => b[1] - a[1]);
  return top && top[1] >= 2 ? { cause: top[0], count: top[1] } : null;
}

/** What most of a game's deaths had in common, as a count and a fact. */
export const PATTERN_TEXT: Record<Cause, (count: number) => string> = {
  outnumbered: (n) => `${n} deaths came against two or more enemies.`,
  unspent: (n) => `${n} deaths came with ${whole(UNSPENT_GOLD)}+ gold unspent.`,
  levels: (n) => `${n} deaths came against a killer ${LEVEL_GAP}+ levels up.`,
  duel: (n) => `${n} deaths were lost duels.`,
  teamdown: (n) => `${n} deaths came with ${TEAM_DOWN} or more of your team already dead.`,
  fed: (n) => `${n} deaths came to an enemy well ahead.`,
  resist: (n) => `${n} deaths came to damage you had no resist against.`,
  structure: (n) => `${n} deaths came from turrets or monsters.`,
};
