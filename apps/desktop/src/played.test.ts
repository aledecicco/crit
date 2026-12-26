import { describe, expect, test } from "vitest";
import { facts, farm, fromMatches, fromRecords, mostPlayedRole, type Played, summary } from "./played";
import { game, scoreLine } from "./testing/games";
import type { Benchmark, MatchView } from "./types";

const played = (overrides: Partial<Played> = {}): Played => ({
  at: 0,
  won: true,
  seconds: 1800,
  role: "JUNGLE",
  score: null,
  cs: null,
  csAtTwenty: null,
  gold: null,
  damage: null,
  vision: null,
  clear: null,
  opponent: null,
  ...overrides,
});

const match = (overrides: Partial<MatchView> = {}): MatchView => ({
  id: "EUW1_1",
  queue_id: 420,
  started_at: 1_000,
  duration_seconds: 1800,
  champion: 103,
  role: "MIDDLE",
  win: true,
  remake: false,
  kills: 5,
  deaths: 2,
  assists: 9,
  creep_score: 210,
  items: [],
  trinket: null,
  summoner_spells: [],
  ...overrides,
});

describe("fromRecords", () => {
  test("reads a recorded game on the champion with everything it kept", () => {
    const mine = scoreLine({
      me: true,
      kills: 4,
      deaths: 2,
      assists: 7,
      cs: 200,
      gold: 12_000,
      damage: 20_000,
      vision: 30,
    });
    const games = [
      game({
        champion: "Viego",
        role: "JUNGLE",
        opponent: "LeeSin",
        first_clear: [90, 115, 140, 165, 190, 201.4],
        teams: [
          { won: true, players: [mine] },
          { won: false, players: [scoreLine({})] },
        ],
      }),
      game({ champion: "Viego", teams: null, cs: [], first_clear: [90, 115] }),
      game({ champion: "Ahri" }),
      game({ champion: "Viego", mode: "aram" }),
    ];
    const [full, bare, ...rest] = fromRecords(games, "Viego");
    expect(rest).toEqual([]);
    expect(full).toMatchObject({
      won: true,
      role: "JUNGLE",
      score: { kills: 4, deaths: 2, assists: 7 },
      cs: 210,
      csAtTwenty: 140,
      gold: 12_000,
      damage: 20_000,
      vision: 30,
      clear: 201.4,
      opponent: "LeeSin",
    });
    expect(bare).toMatchObject({ score: null, cs: null, csAtTwenty: null, gold: null, clear: null });
  });
});

describe("fromMatches", () => {
  test("keeps another player's games on the champion on Summoner's Rift, without remakes", () => {
    const games = fromMatches(
      [match(), match({ champion: 64 }), match({ remake: true }), match({ queue_id: 450 }), match({ win: false })],
      103,
    );
    expect(games.map((g) => g.won)).toEqual([true, false]);
    expect(games[0]).toMatchObject({ at: 1_801_000, cs: 210, score: { kills: 5, deaths: 2, assists: 9 }, clear: null });
  });
});

describe("summary", () => {
  test("adds up the games: record, score, numbers a minute, clears and lane opponents", () => {
    const games = [
      played({
        won: true,
        score: { kills: 6, deaths: 2, assists: 4 },
        cs: 180,
        gold: 12_000,
        damage: 18_000,
        vision: 20,
        clear: 200,
        opponent: "LeeSin",
      }),
      played({ won: false, score: { kills: 2, deaths: 6, assists: 2 }, cs: 150, opponent: "LeeSin", clear: 210 }),
      played({ won: true, opponent: "Kindred", clear: 205 }),
      played({ won: null, opponent: "LeeSin", seconds: 0, cs: 9 }),
    ];
    const all = summary(games);
    expect(all.games).toBe(4);
    expect(all.record).toEqual({ won: 2, lost: 1, rate: 2 / 3 });
    expect(all.score).toEqual({ kills: 4, deaths: 4, assists: 3 });
    expect(all.cs).toBe(5.5);
    expect(all.gold).toBe(400);
    expect(all.damage).toBe(600);
    expect(all.vision).toBe(20);
    expect(all.clears).toMatchObject({ times: [205, 210, 200], fastest: 200, usual: 205, latest: 200 });
    expect(all.clears?.ats).toHaveLength(3);
    expect(all.opponents, "an opponent met once is not listed").toEqual([{ slug: "LeeSin", won: 1, lost: 1 }]);
    expect(all.line.steps).toEqual([]);
  });

  test("says nothing of what no game holds", () => {
    expect(summary([played({ won: null })])).toMatchObject({
      record: null,
      score: null,
      cs: null,
      vision: null,
      clears: null,
      opponents: [],
    });
    const noon = (day: number) => new Date(2026, 0, day, 12).getTime();
    const six = summary(Array.from({ length: 6 }, (_, i) => played({ at: noon(10 - i) })));
    expect(six.line.steps, "the record up to the end of each day, from the fifth game on").toEqual([
      { at: new Date(2026, 0, 9).getTime(), wins: 5, games: 5 },
      { at: new Date(2026, 0, 10).getTime(), wins: 6, games: 6 },
    ]);
  });
});

describe("farm", () => {
  const benchmark = {
    cs: Array.from({ length: 20 }, (_, i) => ({ low: i * 6, mid: (i + 1) * 7, high: (i + 1) * 8 })),
  } as Benchmark;

  test("sets CS a minute in the role beside the usual, and calls it outside the middle half", () => {
    const at = (cs: number, role: Played["role"] = "JUNGLE") => played({ csAtTwenty: cs, role });
    expect(farm([at(170), at(170, "TOP")], "JUNGLE", benchmark)).toEqual({ you: 8.5, usual: 7, standing: "ahead" });
    expect(farm([at(100)], "JUNGLE", benchmark)?.standing).toBe("behind");
    expect(farm([at(140)], "JUNGLE", benchmark)?.standing).toBe("even");
    expect(farm([at(140)], "JUNGLE", null)).toBeNull();
    expect(farm([played()], "JUNGLE", benchmark)).toBeNull();
  });

  test("names the role played most, the one played last of two played as often", () => {
    expect(mostPlayedRole([played({ role: "TOP" }), played(), played({ role: null })])).toBe("TOP");
    expect(mostPlayedRole([played({ role: null })])).toBeNull();
  });
});

describe("facts", () => {
  test("tells short games from long ones when they are won differently", () => {
    const games = [
      ...Array.from({ length: 6 }, (_, i) => played({ seconds: 1400, won: i < 5 })),
      ...Array.from({ length: 6 }, (_, i) => played({ seconds: 2000, won: i < 2 })),
    ];
    expect(facts(games, "Viego")).toEqual([
      "Games on Viego that end before 25:00 are won 83.3% of the time, longer ones 33.3%.",
    ]);
    expect(facts(games.slice(0, 8), "Viego"), "too few long games to say").toEqual([]);
  });

  test("sets the champion beside every other, from ten games of each", () => {
    const here = Array.from({ length: 10 }, (_, i) => played({ won: i < 7 }));
    const there = Array.from({ length: 10 }, (_, i) => ({ won: i < 4 }));
    expect(facts(here, "Viego", there)).toEqual([
      "70.0% of games won on Viego, against 40.0% on every other champion.",
    ]);
    expect(facts(here, "Viego", there.slice(0, 5))).toEqual([]);
    expect(
      facts(
        here,
        "Viego",
        Array.from({ length: 10 }, (_, i) => ({ won: i < 7 })),
      ),
    ).toEqual([]);
  });
});
