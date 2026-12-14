import { describe, expect, test } from "vitest";
import { nemesis, ordinal, partOf } from "./part";
import { death, game, scoreLine } from "./testing/games";
import type { GameRecord, ScoreLine } from "./types";

const name = (slug: string) => (slug === "MonkeyKing" ? "Wukong" : slug);
const full = (overrides: Partial<ScoreLine>): ScoreLine =>
  scoreLine({ kills: 4, deaths: 6, assists: 10, gold: 10_000, damage: 20_000, damage_taken: 20_000, ...overrides });

/** A game of five against five in which the player's line is `mine`. */
const played = (mine: Partial<ScoreLine>, overrides: Partial<GameRecord> = {}): GameRecord =>
  game({
    mode: "aram",
    role: null,
    teams: [
      { won: true, players: [full({ me: true, ...mine }), full({}), full({}), full({}), full({})] },
      { won: false, players: [full({}), full({}), full({}), full({}), full({})] },
    ],
    ...overrides,
  });

describe("the player's part in a game without lanes", () => {
  test("sets each number against the team's and says where the player stands", () => {
    const part = partOf(played({ kills: 8, assists: 12, deaths: 2, damage: 40_000, gold: 12_000 }), name);

    expect(part?.measures.map((m) => [m.key, m.value, m.rank, m.of])).toEqual([
      ["fights", 20, 1, 5],
      ["damage", 40_000, 1, 5],
      ["taken", 20_000, 1, 5],
      ["gold", 12_000, 1, 5],
      ["deaths", 2, 1, 5],
    ]);
    const share = (key: string) => part?.measures.find((m) => m.key === key)?.share;
    expect(share("fights"), "20 of the team's 24 kills").toBeCloseTo(20 / 24);
    expect(share("damage")).toBeCloseTo(40 / 120);
    expect(share("deaths")).toBeCloseTo(2 / 26);
  });

  test("names what stands out, three things at most", () => {
    const best = partOf(played({ kills: 8, assists: 12, deaths: 2, damage: 40_000, damage_taken: 30_000 }), name);
    expect(best?.reads).toEqual([
      "Most damage on your team.",
      "Fewest deaths on your team.",
      "In on more kills than anyone on your team.",
    ]);

    const worst = partOf(played({ kills: 1, assists: 2, deaths: 12, damage: 9_000, damage_taken: 9_000 }), name);
    expect(worst?.reads).toEqual(["Least damage on your team.", "Most deaths on your team."]);

    const even = partOf(played({ damage: 19_000, deaths: 7, assists: 9, damage_taken: 30_000 }), name);
    expect(even?.reads).toEqual([
      "Least damage on your team.",
      "Most deaths on your team.",
      "You took the most damage on your team.",
    ]);
  });

  test("names the champion that took a third of the player's lives", () => {
    const deaths = [death(), death(), death(), death({ killer: "Zed" }), death({ killer: null })];
    expect(nemesis(game({ deaths }))).toEqual({ killer: "MonkeyKing", count: 3, total: 5 });
    expect(nemesis(game({ deaths: deaths.slice(1) })), "two deaths are no pattern").toBeNull();
    const executed = Array.from({ length: 5 }, () => death({ killer: null }));
    expect(nemesis(game({ deaths: [...deaths, ...executed] })), "three of ten is under a third").toBeNull();
    expect(nemesis(game())).toBeNull();

    const part = partOf(played({ damage: 20_000, deaths: 6, assists: 9, damage_taken: 19_000 }, { deaths }), name);
    expect(part?.reads).toEqual(["Wukong killed you 3 times, of your 5 deaths."]);
  });

  test("leaves out what the game did not show, and a pair has no most or least", () => {
    const seen = partOf(played({ gold: null, damage: null, damage_taken: null }), name);
    expect(seen?.measures.map((m) => m.key)).toEqual(["fights", "deaths"]);

    const pair = game({
      teams: [
        { won: true, players: [full({ me: true, damage: 30_000 }), full({})] },
        { won: false, players: [full({}), full({})] },
      ],
    });
    expect(partOf(pair, name)).toMatchObject({ reads: [] });
    expect(partOf(pair, name)?.measures[1]).toMatchObject({ key: "damage", rank: 1, of: 2 });

    const quiet = played({ kills: 0, assists: 0, deaths: 0 });
    for (const team of quiet.teams ?? []) for (const p of team.players) Object.assign(p, { kills: 0, deaths: 0 });
    expect(partOf(quiet, name)?.measures[0]?.share, "a team without kills has no share to speak of").toBeNull();
  });

  test("is nothing without the scoreboard, or without a team", () => {
    expect(partOf(game(), name)).toBeNull();
    const alone = game({
      teams: [
        { won: true, players: [full({ me: true })] },
        { won: false, players: [full({})] },
      ],
    });
    expect(partOf(alone, name), "a duel has no team to stand against").toBeNull();
    const watched = game({
      teams: [
        { won: true, players: [full({}), full({})] },
        { won: false, players: [full({})] },
      ],
    });
    expect(partOf(watched, name)).toBeNull();
  });
});

test("says a place as it is spoken", () => {
  expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 103].map(ordinal)).toEqual([
    "1st",
    "2nd",
    "3rd",
    "4th",
    "11th",
    "12th",
    "13th",
    "21st",
    "22nd",
    "103rd",
  ]);
});
