import { CS_TO_WIN } from "./duelGoals";
import { plural } from "./format";
import type {
  ChampionId,
  Duel,
  DuelLive,
  DuelRecord,
  DuelRule,
  DuelSeason,
  DuelStage,
  DuelTerms,
  DuelView,
} from "./types";

/** How long a challenge waits for its answer, in seconds; the server's own. */
export const CHALLENGE_SECONDS = 60;

export const RULES: { rule: DuelRule; label: string; told: string }[] = [
  { rule: "CLASSIC", label: "Classic", told: "First blood, 100 CS or first tower, whichever comes first" },
  { rule: "FIRST_BLOOD", label: "First blood", told: "First kill wins" },
  { rule: "HUNDRED_CS", label: "100 CS", told: "First to 100 CS wins" },
  { rule: "FIRST_TOWER", label: "First tower", told: "First tower down wins" },
];

export const ruleLabel = (rule: DuelRule) => RULES.find((r) => r.rule === rule)?.label ?? rule;
export const ruleTold = (rule: DuelRule) => RULES.find((r) => r.rule === rule)?.told ?? "";

/** The other player of a duel, seen by `me`. */
export const rival = (duel: Duel, me: string) => (duel.challenger.puuid === me ? duel.opponent : duel.challenger);

/**
 * What a duel is set to, one short line a term: the rule, the champions when they are set (told
 * for the player `me`), and the runes when they are.
 */
export function termsLines(duel: Duel, me: string, name: (id: ChampionId) => string): string[] {
  const { champions, runes } = duel.terms;
  const lines = [ruleTold(duel.terms.rule)];
  if (champions.kind === "mirror") lines.push(`Both on ${name(champions.champion)}`);
  if (champions.kind === "each") {
    const [mine, theirs] =
      duel.challenger.puuid === me
        ? [champions.challenger, champions.opponent]
        : [champions.opponent, champions.challenger];
    lines.push(`You on ${name(mine)}, ${rival(duel, me).name} on ${name(theirs)}`);
  }
  if (runes) lines.push("Runes set: both wear the challenger's page");
  return lines;
}

/** "3–1" */
export const recordText = (r: DuelRecord) => `${r.wins}–${r.losses}`;

/** The share of duels won as a whole percent; null without duels. */
export const wonShare = (r: DuelRecord) =>
  r.wins + r.losses === 0 ? null : Math.round((r.wins / (r.wins + r.losses)) * 100);

/** Seconds a challenge still waits, at `now` in milliseconds. */
export const secondsLeft = (duel: Duel, now: number) =>
  Math.max(0, Math.ceil(duel.created_at + CHALLENGE_SECONDS - now / 1000));

const STAGES: Record<DuelStage, (rival: string) => string> = {
  inviting: (rival) => `Lobby made. Waiting for ${rival} to join.`,
  invited: (rival) => `Waiting for ${rival}'s lobby invitation.`,
  picking: () => "Both in. Pick your champion in the client.",
  playing: () => "Playing.",
  reported: (rival) => `Result sent. Waiting for ${rival}'s side.`,
};

/** Where the duel that is on stands, in a sentence. */
export function stageText(view: DuelView): string | null {
  const duel = view.home.active;
  if (!duel) return null;
  const other = rival(duel, view.me).name;
  return view.stage ? STAGES[view.stage](other) : `Open the League client to play ${other}.`;
}

/** How a duel that ended went for `me`: the result, and what it did to their season points. */
export function resultText(duel: Duel, me: string): { title: string; line: string } {
  const other = rival(duel, me).name;
  if (duel.state === "void") {
    return { title: "Duel void", line: `It does not count: ${duel.void_reason ?? "it was not played to its terms"}.` };
  }
  const won = duel.winner === me;
  const change = duel.points_change?.[duel.challenger.puuid === me ? 0 : 1];
  const points = change
    ? ` ${change > 0 ? "+" : "−"}${Math.abs(change)} ${Math.abs(change) === 1 ? "point" : "points"}.`
    : "";
  return { title: won ? "Duel won" : "Duel lost", line: `${won ? "You beat" : "You lost to"} ${other}.${points}` };
}

/** The month a season is played in, from its id: `2026-12` is December. */
export function seasonName(id: string): string {
  const [year, month] = id.split("-").map(Number);
  return new Date(Date.UTC(year ?? 0, (month ?? 1) - 1)).toLocaleString("en", { month: "long", timeZone: "UTC" });
}

/** A day as `1 Dec`, from Unix seconds. */
export function dayText(seconds: number): string {
  return new Date(seconds * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

/** Where a season is, in a few words. */
export function seasonText(season: DuelSeason): string {
  if (season.state === "sign_up") return `Starts ${dayText(season.starts_at)} · ${season.players} joined`;
  if (season.state === "waiting") return `${season.players} of ${plural(season.needed, "player")} to start`;
  return `${plural(season.players, "player")} · ends ${dayText(season.ends_at)}`;
}

/** The terms a challenge is sent with from the composer's choices. */
export function composeTerms(
  rule: DuelRule,
  champions: "free" | "played" | "mirror",
  picks: { mine: ChampionId; theirs: ChampionId },
  runes: number[] | null,
): DuelTerms {
  const lock: DuelTerms["champions"] =
    champions === "played"
      ? { kind: "each", challenger: picks.mine, opponent: picks.theirs }
      : champions === "mirror"
        ? { kind: "mirror", champion: picks.mine }
        : { kind: "free" };
  return { rule, champions: lock, runes: runes && runes.length > 0 ? runes : null };
}

/**
 * The duel a champion select or a game belongs to: the one that is on, from the moment both
 * players are in its lobby. Before that, and with no duel on, whatever the client shows is not it.
 */
export function duelOn(view: DuelView | null): Duel | null {
  const stage = view?.stage;
  return view?.home.active && (stage === "picking" || stage === "playing" || stage === "reported")
    ? view.home.active
    : null;
}

/** The champions a duel is set to, as (mine, theirs) for the player `me`; null when the pick is free. */
export function lockedPicks(duel: Duel, me: string): [ChampionId, ChampionId] | null {
  const lock = duel.terms.champions;
  if (lock.kind === "mirror") return [lock.champion, lock.champion];
  if (lock.kind === "free") return null;
  return duel.challenger.puuid === me ? [lock.challenger, lock.opponent] : [lock.opponent, lock.challenger];
}

/** One of the things a duel can be played to, and where it stands. */
export interface Goal {
  rule: Exclude<DuelRule, "CLASSIC">;
  label: string;
  /** Who has it: the player, the other, or nobody yet. */
  taken: "mine" | "theirs" | null;
  /** In a sentence fragment: `Open`, `You drew it`, `72 / 100`. */
  told: string;
  /** For the race to 100 CS: both scores, the player's first. */
  race?: [number, number];
}

const taken = (mine: boolean | null | undefined): Goal["taken"] => (mine == null ? null : mine ? "mine" : "theirs");

/**
 * The goals a duel under `rule` is played to, each as the game shows it now: Classic counts all
 * three, any other rule its own. Before the game, `live` is absent and every goal is open.
 */
export function goals(rule: DuelRule, live: DuelLive | null | undefined, rival: string): Goal[] {
  const counts = (r: DuelRule) => rule === r || rule === "CLASSIC";
  const found: Goal[] = [];
  if (counts("FIRST_BLOOD")) {
    const who = taken(live?.first_blood);
    found.push({
      rule: "FIRST_BLOOD",
      label: "First blood",
      taken: who,
      told: who === "mine" ? "You drew it" : who === "theirs" ? `${rival} drew it` : "First kill wins",
    });
  }
  if (counts("HUNDRED_CS")) {
    const [mine, theirs] = live?.cs ?? [0, 0];
    const reached = mine >= CS_TO_WIN || theirs >= CS_TO_WIN;
    const who = reached && mine !== theirs ? (mine > theirs ? "mine" : "theirs") : null;
    found.push({
      rule: "HUNDRED_CS",
      label: `${CS_TO_WIN} CS`,
      taken: who,
      told: live ? `${Math.min(mine, CS_TO_WIN)} / ${CS_TO_WIN}` : `First to ${CS_TO_WIN} CS wins`,
      race: live ? [mine, theirs] : undefined,
    });
  }
  if (counts("FIRST_TOWER")) {
    const who = taken(live?.first_tower);
    found.push({
      rule: "FIRST_TOWER",
      label: "First tower",
      taken: who,
      told: who === "mine" ? "You took it" : who === "theirs" ? `${rival} took it` : "First tower down wins",
    });
  }
  return found;
}

/** How the duel in its game ended for the player, once it has: the headline and what decided it. */
export function verdictText(live: DuelLive | null | undefined, rival: string): { title: string; line: string } | null {
  if (!live) return null;
  if (live.void_reason) return { title: "Duel void", line: `It does not count: ${live.void_reason}.` };
  if (!live.verdict) return null;
  const by = ruleLabel(live.verdict.by);
  return live.verdict.won
    ? { title: "Duel won", line: `${by}. You beat ${rival}.` }
    : { title: "Duel lost", line: `${by}. ${rival} got there first.` };
}

/**
 * What stops a duel's champion select from counting, while it can still be fixed: the champion the
 * player shows is not the one it is set to, or the rune page they have selected is not its page.
 */
export function draftWarnings(
  duel: Duel,
  me: string,
  shown: ChampionId | null,
  runesWorn: boolean | null,
  name: (id: ChampionId) => string,
): string[] {
  const warnings: string[] = [];
  const set = lockedPicks(duel, me)?.[0];
  if (set !== undefined && shown !== null && shown !== set) {
    warnings.push(`This duel is set to ${name(set)}. On ${name(shown)} it will not count.`);
  }
  if (duel.terms.runes && runesWorn === false) {
    warnings.push(
      "Your rune page is not the one this duel is set to. Import the duel's runes below, or it will not count.",
    );
  }
  return warnings;
}
