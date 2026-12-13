import { describe, expect, it } from "vitest";
import {
  composeTerms,
  draftWarnings,
  duelOn,
  goals,
  lockedPicks,
  recordText,
  resultText,
  rival,
  seasonName,
  seasonText,
  secondsLeft,
  stageText,
  termsLines,
  verdictText,
  wonShare,
} from "./duels";
import type { Duel, DuelLive, DuelView } from "./types";

const duel = (over: Partial<Duel> = {}): Duel => ({
  id: "d",
  challenger: { puuid: "me", name: "Me" },
  opponent: { puuid: "them", name: "Mako" },
  terms: { rule: "CLASSIC", champions: { kind: "free" }, runes: null },
  state: "accepted",
  ranked: false,
  created_at: 1000,
  winner: null,
  void_reason: null,
  points_change: null,
  ...over,
});
const name = (id: number) => ({ 103: "Ahri", 238: "Zed" })[id] ?? `#${id}`;

describe("duels", () => {
  it("tells a duel's terms for the player reading them", () => {
    expect(termsLines(duel(), "me", name)).toEqual(["First blood, 100 CS or first tower, whichever comes first"]);
    const set = duel({
      terms: { rule: "FIRST_BLOOD", champions: { kind: "each", challenger: 103, opponent: 238 }, runes: [8112] },
    });
    expect(termsLines(set, "me", name)).toEqual([
      "First kill wins",
      "You on Ahri, Mako on Zed",
      "Runes set: both wear the challenger's page",
    ]);
    expect(termsLines(set, "them", name)[1]).toBe("You on Zed, Me on Ahri");
    const mirror = duel({ terms: { rule: "HUNDRED_CS", champions: { kind: "mirror", champion: 103 }, runes: null } });
    expect(termsLines(mirror, "me", name)).toEqual(["First to 100 CS wins", "Both on Ahri"]);
    expect(rival(set, "them").name).toBe("Me");
  });

  it("counts a challenge down from a minute", () => {
    expect(secondsLeft(duel(), 1_000_000)).toBe(60);
    expect(secondsLeft(duel(), 1_045_500)).toBe(15);
    expect(secondsLeft(duel(), 1_100_000)).toBe(0);
  });

  it("names a season and says where it is", () => {
    const season = {
      id: "2026-12",
      starts_at: 1_796_083_200,
      ends_at: 1_798_502_400,
      players: 12,
      needed: 20,
      joined: false,
    };
    expect(seasonName("2026-12")).toBe("December");
    expect(seasonText({ ...season, state: "sign_up" })).toBe("Starts 1 Dec · 12 joined");
    expect(seasonText({ ...season, state: "waiting" })).toBe("12 of 20 players to start");
    expect(seasonText({ ...season, state: "running", players: 326 })).toBe("326 players · ends 29 Dec");
  });

  it("tells where the duel that is on stands", () => {
    const view = (stage: DuelView["stage"]): DuelView => ({
      me: "me",
      stage,
      live: null,
      runes_worn: null,
      home: {
        incoming: [],
        outgoing: [],
        active: duel(),
        last: null,
        queued: false,
        season: {
          id: "2026-12",
          starts_at: 1_796_083_200,
          ends_at: 1_798_502_400,
          state: "running",
          players: 326,
          needed: 20,
          joined: true,
        },
        standing: null,
        placements: [],
        record: { wins: 0, losses: 0 },
        versus: [],
      },
    });
    expect(stageText(view("inviting"))).toBe("Lobby made. Waiting for Mako to join.");
    expect(stageText(view("playing"))).toBe("Playing.");
    expect(stageText(view(null))).toBe("Open the League client to play Mako.");
  });

  it("tells a result with what it did to the season points", () => {
    expect(resultText(duel({ state: "finished", winner: "me", points_change: [3, -1] }), "me")).toEqual({
      title: "Duel won",
      line: "You beat Mako. +3 points.",
    });
    expect(resultText(duel({ state: "finished", winner: "me", points_change: [3, -1] }), "them")).toEqual({
      title: "Duel lost",
      line: "You lost to Me. −1 point.",
    });
    expect(resultText(duel({ state: "finished", winner: "them", points_change: [0, 3] }), "me").line).toBe(
      "You lost to Mako.",
    );
    expect(resultText(duel({ state: "finished", winner: "them" }), "me").line).toBe("You lost to Mako.");
    expect(
      resultText(duel({ state: "void", void_reason: "Mako did not wear the runes the duel was set to" }), "me"),
    ).toEqual({
      title: "Duel void",
      line: "It does not count: Mako did not wear the runes the duel was set to.",
    });
  });

  it("composes terms from the challenger's choices", () => {
    const picks = { mine: 103, theirs: 238 };
    expect(composeTerms("CLASSIC", "free", picks, null)).toEqual({
      rule: "CLASSIC",
      champions: { kind: "free" },
      runes: null,
    });
    expect(composeTerms("FIRST_BLOOD", "played", picks, [8112]).champions).toEqual({
      kind: "each",
      challenger: 103,
      opponent: 238,
    });
    expect(composeTerms("FIRST_BLOOD", "mirror", picks, []).champions).toEqual({ kind: "mirror", champion: 103 });
    expect(composeTerms("FIRST_BLOOD", "mirror", picks, []).runes).toBeNull();
  });

  it("tells a record and its share", () => {
    expect(recordText({ wins: 3, losses: 1 })).toBe("3–1");
    expect(wonShare({ wins: 3, losses: 1 })).toBe(75);
    expect(wonShare({ wins: 0, losses: 0 })).toBeNull();
  });
});

describe("a duel in its game", () => {
  const live = (over: Partial<DuelLive> = {}): DuelLive => ({
    champions: ["Ahri", "Zed"],
    cs: [0, 0],
    first_blood: null,
    first_tower: null,
    verdict: null,
    void_reason: null,
    ...over,
  });
  const view = (stage: DuelView["stage"], active: Duel | null = duel()): DuelView =>
    ({ me: "me", stage, live: null, runes_worn: null, home: { active } }) as DuelView;

  it("belongs to champion select and the game only once both players are in its lobby", () => {
    expect(duelOn(null)).toBeNull();
    expect(duelOn(view("inviting"))).toBeNull();
    expect(duelOn(view("invited"))).toBeNull();
    expect(duelOn(view("picking"))?.id).toBe("d");
    expect(duelOn(view("playing"))?.id).toBe("d");
    expect(duelOn(view("picking", null))).toBeNull();
  });

  it("reads the champions it is set to for the player asking", () => {
    expect(lockedPicks(duel(), "me")).toBeNull();
    const each = duel({
      terms: { rule: "CLASSIC", champions: { kind: "each", challenger: 103, opponent: 238 }, runes: null },
    });
    expect(lockedPicks(each, "me")).toEqual([103, 238]);
    expect(lockedPicks(each, "them")).toEqual([238, 103]);
    const mirror = duel({ terms: { rule: "CLASSIC", champions: { kind: "mirror", champion: 103 }, runes: null } });
    expect(lockedPicks(mirror, "them")).toEqual([103, 103]);
  });

  it("plays Classic to all three goals and any other rule to its own, each open before the game", () => {
    expect(goals("CLASSIC", null, "Mako").map((g) => [g.rule, g.taken, g.told])).toEqual([
      ["FIRST_BLOOD", null, "First kill wins"],
      ["HUNDRED_CS", null, "First to 100 CS wins"],
      ["FIRST_TOWER", null, "First tower down wins"],
    ]);
    expect(goals("FIRST_TOWER", null, "Mako").map((g) => g.rule)).toEqual(["FIRST_TOWER"]);
  });

  it("fills the goals in as the game goes: the CS race by its scores, a goal by who took it", () => {
    const [blood, cs, tower] = goals("CLASSIC", live({ cs: [72, 64], first_tower: false }), "Mako");
    expect(blood?.taken).toBeNull();
    expect(cs).toMatchObject({ taken: null, told: "72 / 100", race: [72, 64] });
    expect(tower).toMatchObject({ taken: "theirs", told: "Mako took it" });
    const [won] = goals("FIRST_BLOOD", live({ first_blood: true }), "Mako");
    expect(won).toMatchObject({ taken: "mine", told: "You drew it" });
    expect(goals("HUNDRED_CS", live({ cs: [101, 96] }), "Mako")[0]).toMatchObject({ taken: "mine", told: "100 / 100" });
    expect(goals("HUNDRED_CS", live({ cs: [88, 100] }), "Mako")[0]?.taken).toBe("theirs");
  });

  it("tells the verdict the moment the game decides it, and a void game over any verdict", () => {
    expect(verdictText(null, "Mako")).toBeNull();
    expect(verdictText(live(), "Mako")).toBeNull();
    expect(verdictText(live({ verdict: { won: true, by: "HUNDRED_CS" } }), "Mako")).toEqual({
      title: "Duel won",
      line: "100 CS. You beat Mako.",
    });
    expect(verdictText(live({ verdict: { won: false, by: "FIRST_BLOOD" } }), "Mako")?.title).toBe("Duel lost");
    const off = live({ verdict: { won: true, by: "FIRST_BLOOD" }, void_reason: "you played Zed, not Ahri" });
    expect(verdictText(off, "Mako")).toEqual({
      title: "Duel void",
      line: "It does not count: you played Zed, not Ahri.",
    });
  });

  it("warns in champion select while the champion shown or the rune page is not the duel's", () => {
    const set = duel({
      terms: { rule: "CLASSIC", champions: { kind: "each", challenger: 103, opponent: 238 }, runes: [8112] },
    });
    expect(draftWarnings(set, "me", 103, true, name)).toEqual([]);
    expect(draftWarnings(set, "me", null, null, name), "nothing shown and the client not asked yet").toEqual([]);
    expect(draftWarnings(set, "me", 238, false, name)).toEqual([
      "This duel is set to Ahri. On Zed it will not count.",
      "Your rune page is not the one this duel is set to. Import the duel's runes below, or it will not count.",
    ]);
    expect(draftWarnings(duel(), "me", 238, false, name), "a free duel sets nothing").toEqual([]);
  });
});
