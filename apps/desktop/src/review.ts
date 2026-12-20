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

/** Why the player died, in a few words, and what to do about it the next time. */
export interface Verdict {
  cause: Cause;
  reason: string;
  advice: string;
}

/**
 * The one reason a death is put down to, the most telling of its `causes`, with what the player
 * could have done: said from what the scoreboard showed at the time, the numbers in it the
 * death's own. Null for a death nothing on the scoreboard explains.
 */
export function verdict(death: Death, name: (slug: string) => string, around: Around = {}): Verdict | null {
  const place = around.place ?? null;
  const found = reasoned(death, name, around.lean);
  // On their ground, outnumbered or alone, where it happened is what to change.
  if (found && place && place !== "river" && (found.cause === "outnumbered" || found.cause === "duel")) {
    const where = place === "jungle" ? "in their jungle" : "under their turrets";
    return {
      ...found,
      reason: place === "jungle" ? "Caught in their jungle" : "Caught under their turrets",
      advice:
        found.cause === "outnumbered"
          ? `${death.enemies} of them, ${where}. Go that deep with your team, or with wards down.`
          : `Alone ${where}. Go that deep with your team, or with wards down.`,
    };
  }
  return found;
}

function reasoned(death: Death, name: (slug: string) => string, lean: Damage | null | undefined): Verdict | null {
  const killer = death.killer ? name(death.killer) : null;
  const gap = death.killer_level === null ? 0 : death.killer_level - death.level;
  const levels = (n: number) => (n === 1 ? "a level" : `${n} levels`);
  const down = death.allies_dead ?? 0;
  if (down >= TEAM_DOWN && death.enemies >= 1) {
    return {
      cause: "teamdown",
      reason: `${down} of your team down`,
      advice: `${down} of your team were dead. Give the ground up until they are back.`,
    };
  }
  if (death.enemies >= 2) {
    return {
      cause: "outnumbered",
      reason: `Caught by ${death.enemies}`,
      advice:
        killer && gap >= LEVEL_GAP
          ? `${death.enemies} of them, and ${killer} ${levels(gap)} up. Wait for your team.`
          : `${death.enemies} of them were there. Check the map before you go in.`,
    };
  }
  if (killer && gap >= LEVEL_GAP) {
    return {
      cause: "levels",
      reason: `${levels(gap)} down`,
      advice: `${killer} was level ${death.killer_level} to your ${death.level}. Farm back before you fight them.`,
    };
  }
  const ahead = fed(death);
  if (killer && ahead) {
    return {
      cause: "fed",
      reason: `${killer} was ${ahead[0]}/${ahead[1]}`,
      advice: `${killer} was ${ahead[0]}/${ahead[1]}. Do not meet them alone.`,
    };
  }
  if (death.unspent_gold >= UNSPENT_GOLD) {
    return {
      cause: "unspent",
      reason: `${whole(death.unspent_gold)} gold unspent`,
      advice: `You fought with ${whole(death.unspent_gold)} gold unspent. Back and buy first.`,
    };
  }
  const bare = unprotected(death, lean);
  if (bare) {
    return {
      cause: "resist",
      reason: `${bare.points} ${RESIST[bare.kind]}`,
      advice: `Their damage is mostly ${bare.kind} and you had ${bare.points} ${RESIST[bare.kind]}. Buy some.`,
    };
  }
  if (death.enemies === 1 && killer) {
    const advice =
      gap >= 1
        ? `${killer} was a level up. Wait for the level, or for help.`
        : gap <= -1
          ? `You were ${levels(-gap)} up and lost it. Check what ${killer} has built.`
          : death.at < EARLY
            ? "An early fight, even in levels. Take the first waves for farm, not kills."
            : `Even in levels. Start it once ${killer} has used what they win with.`;
    return { cause: "duel", reason: "Lost the duel", advice };
  }
  if (!death.killer && death.enemies === 0) {
    return {
      cause: "structure",
      reason: "Turret or monster",
      advice: "No champion killed you. Leave sooner on low health.",
    };
  }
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

export const PATTERN_TEXT: Record<Cause, (count: number) => string> = {
  outnumbered: (n) => `${n} deaths came against two or more enemies. Check the map before you commit.`,
  unspent: (n) => `${n} deaths came with ${whole(UNSPENT_GOLD)}+ gold in your pocket. Back and spend it.`,
  levels: (n) => `${n} deaths came against a killer ${LEVEL_GAP}+ levels up. Avoid fights while behind in levels.`,
  duel: (n) => `${n} deaths were lost duels. Learn when your champion wins one.`,
  teamdown: (n) =>
    `${n} deaths came with ${TEAM_DOWN} or more of your team already dead. Give the ground up until they are back.`,
  fed: (n) => `${n} deaths came to an enemy well ahead. Do not meet them alone.`,
  resist: (n) => `${n} deaths came to damage you had no resist against.`,
  structure: (n) => `${n} deaths came from turrets or monsters.`,
};
