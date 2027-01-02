import { describe, expect, test } from "vitest";
import { wholePercent } from "./format";
import { game } from "./testing/games";
import { byDayPart, current, patterns, records, sessionForm, verdict, warnings } from "./tilt";
import type { GameRecord } from "./types";
import { chance } from "./verdict";

const HALF_HOUR = 30 * 60_000;

/** Back-to-back half-hour games starting at a local time, returned newest first. */
function session(day: number, hour: number, results: (boolean | null)[]): GameRecord[] {
  const start = new Date(2026, 0, day, hour).getTime();
  return results.map((won, i) => game({ ended_at: start + (i + 1) * HALF_HOUR, seconds: 1800, won })).reverse();
}

const tally = (games: GameRecord[], situation: string) => records(games).find((r) => r.situation === situation);

describe("records", () => {
  test("knows the situation each game started in", () => {
    const games = [...session(2, 1, [true]), ...session(1, 18, [true, false, false, false])];
    expect(tally(games, "losing_streak")).toMatchObject({ games: 1, wins: 0, otherGames: 4, otherWins: 2 });
    expect(tally(games, "long_session")).toMatchObject({ games: 1, wins: 0 });
    expect(tally(games, "late_night")).toMatchObject({ games: 1, wins: 1, otherGames: 4, otherWins: 1 });
  });

  test("a break ends the streak and the session, and unknown results neither count nor break a streak", () => {
    const games = [...session(1, 21, [false]), ...session(1, 18, [false, null, false])];
    expect(tally(games, "losing_streak")).toMatchObject({ games: 0 });
    expect(tally(games, "long_session")).toMatchObject({ games: 0, otherGames: 3 });
  });
});

describe("current", () => {
  const lastNight = session(1, 18, [true, false, false]);
  const end = lastNight[0]?.ended_at ?? 0;

  test("reads the streak and the session length from the games just played", () => {
    expect([...current(lastNight, end + 10 * 60_000)].sort()).toEqual(["long_session", "losing_streak"]);
  });

  test("a break clears both, and the hour alone can be late", () => {
    expect([...current(lastNight, end + 2 * 60 * 60_000)]).toEqual(["cold_start"]);
    expect([...current(lastNight, new Date(2026, 0, 2, 1).getTime())].sort()).toEqual(["cold_start", "late_night"]);
  });
});

describe("warnings", () => {
  test("speak only for situations the player is in and does worse in, on enough games", () => {
    const history = Array.from({ length: 10 }, (_, d) => session(10 - d, 18, [true, false, false, false])).flat();
    const now = (history[0]?.ended_at ?? 0) + 60 * 60_000;
    const tonight = [...session(20, 18, [true, false, false]), ...history];
    const end = tonight[0]?.ended_at ?? 0;

    expect(warnings(tonight, end + 5 * 60_000).map((w) => w.situation)).toEqual(["losing_streak", "long_session"]);
    expect(warnings(history, now)).toEqual([]);
    expect(warnings(tonight.slice(0, 20), end + 5 * 60_000), "too few games to say").toEqual([]);
  });
});

describe("cold starts", () => {
  test("the first game of each session is its own situation, for the warm-up effect", () => {
    const games = [...session(2, 18, [false, true]), ...session(1, 18, [false, true, true])];
    expect(tally(games, "cold_start")).toMatchObject({ games: 2, wins: 0, otherGames: 3, otherWins: 3 });
  });
});

/** Ten evenings with the same results, newest first. */
const evenings = (results: boolean[]) => Array.from({ length: 10 }, (_, d) => session(10 - d, 18, results)).flat();
const soonAfter = (games: GameRecord[]) => (games[0]?.ended_at ?? 0) + 60_000;

describe("limits", () => {
  const label = (games: GameRecord[], situation: string) => tally(games, situation)?.label;

  test("a streak and a long session start where the player's own win rate drops the furthest", () => {
    const tiltsAtOnce = evenings([true, false, false, false]);
    expect(label(tiltsAtOnce, "losing_streak")).toBe("After a loss");
    expect(label(tiltsAtOnce, "long_session")).toBe("Game 3 and later");

    const fadesLate = evenings([true, true, true, true, true, false]);
    expect(label(fadesLate, "long_session")).toBe("Game 6 and later");
  });

  test("stand at two losses and game four until the games say", () => {
    // Two wins then two losses one evening, the other way round the next: nothing tells the games apart.
    const even = Array.from({ length: 10 }, (_, d) =>
      session(10 - d, 18, d % 2 ? [true, true, false, false] : [false, false, true, true]),
    ).flat();
    expect(label(even, "losing_streak")).toBe("After 2 losses in a row");
    expect(label(even, "long_session")).toBe("Game 4 and later");
  });
});

describe("sessionForm", () => {
  test("is fresh before a session and steady inside one", () => {
    const history = Array.from({ length: 10 }, (_, d) =>
      session(10 - d, 18, d % 2 ? [true, false] : [false, true]),
    ).flat();
    expect(sessionForm(history, soonAfter(history) + 3 * 60 * 60_000)).toEqual({
      form: "fresh",
      played: 0,
      losses: 0,
      reasons: [],
    });
    const tonight = [...session(20, 18, [true]), ...history];
    expect(sessionForm(tonight, soonAfter(tonight))).toEqual({ form: "steady", played: 1, losses: 0, reasons: [] });
  });

  test("says so when the player's first games go better", () => {
    const history = evenings([true, false, false, false]);
    expect(sessionForm(history, soonAfter(history) + 3 * 60 * 60_000)).toMatchObject({
      form: "fresh",
      reasons: [{ label: "First game of a session", rate: 1, other: 0, more: true }],
    });
  });

  test("is cold before the first game and warm after it when the player's first games go worse", () => {
    const history = evenings([false, true, true]);
    expect(sessionForm(history, soonAfter(history) + 3 * 60 * 60_000)).toMatchObject({
      form: "cold",
      reasons: [{ label: "First game of a session", rate: 0, other: 1, more: false }],
    });
    const tonight = [...session(20, 18, [false]), ...history];
    expect(sessionForm(tonight, soonAfter(tonight))).toMatchObject({
      form: "warm",
      played: 1,
      reasons: [
        { label: "Game 2 and later", rate: 1, other: 0, more: true },
        { label: "After a loss", rate: 1, more: true },
      ],
    });
  });

  test("stays cold through as many opening games as go worse for the player, then warms up", () => {
    const history = evenings([false, false, true, true]);
    expect(tally(history, "cold_start")?.label).toBe("First 2 games of a session");
    const one = [...session(20, 18, [true]), ...history];
    expect(sessionForm(one, soonAfter(one))).toMatchObject({
      form: "cold",
      played: 1,
      reasons: [{ label: "First 2 games of a session", other: 1, more: false }],
    });
    const two = [...session(20, 18, [true, true]), ...history];
    expect(sessionForm(two, soonAfter(two))).toMatchObject({
      form: "warm",
      reasons: [{ label: "Game 3 and later", rate: 1, more: true }],
    });
  });

  test("is tilted on a losing streak that costs the player, with every reason that holds", () => {
    const rough = [...session(20, 18, [true, false, false]), ...evenings([true, false, false, false])];
    expect(sessionForm(rough, soonAfter(rough))).toEqual({
      form: "tilted",
      played: 3,
      losses: 2,
      reasons: [
        { label: "After a loss", rate: 0, other: 0.5, against: "otherwise", more: false },
        { label: "Game 3 and later", rate: 0, other: 0.5, against: "otherwise", more: false },
      ],
    });
  });

  test("is tired from the game where a long session costs the player", () => {
    const history = evenings([true, true, true, true, false, false]);
    const three = [...session(20, 18, [true, true, true]), ...history];
    expect(sessionForm(three, soonAfter(three))).toMatchObject({ form: "steady", reasons: [] });
    const four = [...session(20, 18, [true, true, true, true]), ...history];
    expect(sessionForm(four, soonAfter(four))).toMatchObject({
      form: "tired",
      reasons: [{ label: "Game 5 and later", rate: 0, other: 1, more: false }],
    });
  });

  test("is tired late at night when those games go worse", () => {
    const late = Array.from({ length: 10 }, (_, d) => session(10 - d, 1, [false])).flat();
    const history = [...late, ...evenings([true])];
    expect(sessionForm(history, new Date(2026, 0, 21, 1).getTime())).toMatchObject({
      form: "tired",
      reasons: [{ label: "Midnight to 5 a.m.", rate: 0, other: 1, more: false }],
    });
  });
});

describe("sessionForm and the profile's patterns", () => {
  /** Ten afternoons and ten evenings, a game in each: the afternoons all one way, the evenings the other. */
  const days = (afternoonsWon: boolean) =>
    Array.from({ length: 10 }, (_, d) => [
      ...session(10 - d, 20, [!afternoonsWon]),
      ...session(10 - d, 14, [afternoonsWon]),
    ]).flat();
  const at = (hour: number) => new Date(2026, 0, 21, hour).getTime();

  test("says so at a time of day the player wins more in", () => {
    expect(sessionForm(days(true), at(14))).toMatchObject({
      form: "fresh",
      reasons: [{ label: "Afternoons (12–18)", rate: 1, other: 0, against: "other times", more: true }],
    });
  });

  test("is off at a time of day the player wins less in", () => {
    expect(sessionForm(days(true), at(20))).toMatchObject({
      form: "off",
      reasons: [{ label: "Evenings (18–24)", rate: 0, other: 1, against: "other times", more: false }],
    });
  });

  test("is sharp inside a session when what the next game starts in only goes better", () => {
    const today = [...session(21, 13, [true]), ...days(true)];
    expect(sessionForm(today, at(14))).toMatchObject({
      form: "sharp",
      played: 1,
      reasons: [{ label: "Afternoons (12–18)", rate: 1, other: 0, against: "other times", more: true }],
    });
  });

  test("reads every pattern the profile shows that the next game starts in, and no other", () => {
    for (const games of [days(true), days(false), evenings([true, false, false, false])]) {
      for (const hour of [9, 14, 20]) {
        const shown = new Set(patterns(games).map((p) => p.label));
        for (const reason of sessionForm(games, at(hour)).reasons) {
          expect(shown.has(reason.label), reason.label).toBe(true);
        }
      }
    }
    const labels = sessionForm(days(true), at(14)).reasons.map((r) => r.label);
    expect(labels, "not the evenings, in the afternoon").not.toContain("Evenings (18–24)");
  });
});

describe("byDayPart", () => {
  test("splits games by when they started, local time", () => {
    const games = [...session(3, 1, [true]), ...session(2, 9, [false, true]), ...session(1, 20, [true, null])];
    expect(byDayPart(games)).toEqual([
      { part: "morning", games: 2, wins: 1, otherGames: 2, otherWins: 2, tried: 4 },
      { part: "afternoon", games: 0, wins: 0, otherGames: 4, otherWins: 3, tried: 4 },
      { part: "evening", games: 1, wins: 1, otherGames: 3, otherWins: 2, tried: 4 },
      { part: "night", games: 1, wins: 1, otherGames: 3, otherWins: 2, tried: 4 },
    ]);
  });
});

describe("patterns", () => {
  test("calls each slice with enough games against the rest, the widest gap first", () => {
    // Twenty sessions of a win then three losses: ten in the evening, ten in the morning.
    const games = Array.from({ length: 20 }, (_, i) => session(20 - i, i < 10 ? 9 : 18, [true, false, false, false]));
    expect(
      patterns(games.flat()).map((p) => [
        p.label,
        wholePercent(p.rate),
        p.verdict,
        `${wholePercent(p.other)} ${p.against}`,
      ]),
    ).toEqual([
      ["First game of a session", "100%", "better", "0% otherwise"],
      ["After a loss", "0%", "worse", "50% otherwise"],
      ["Game 3 and later", "0%", "worse", "50% otherwise"],
    ]);
    expect(patterns(games.slice(0, 2).flat()), "too few games to say").toEqual([]);
  });

  test("calls a time of day better or worse than the rest", () => {
    // Mornings win three times then lose; evenings win once then lose three times.
    const games = Array.from({ length: 20 }, (_, i) =>
      session(20 - i, i < 10 ? 9 : 18, i < 10 ? [true, true, true, false] : [true, false, false, false]),
    );
    expect(
      patterns(games.flat()).map((p) => [
        p.label,
        wholePercent(p.rate),
        p.verdict,
        `${wholePercent(p.other)} ${p.against}`,
      ]),
    ).toEqual([
      ["After a loss", "0%", "worse", "67% otherwise"],
      ["Game 4 and later", "0%", "worse", "67% otherwise"],
      ["Mornings (5–12)", "75%", "better", "25% other times"],
      ["Evenings (18–24)", "25%", "worse", "75% other times"],
    ]);
  });

  test("says the night once, as the late-night situation", () => {
    // Ten nights lost, ten evenings won.
    const games = Array.from({ length: 10 }, (_, d) => [
      ...session(10 - d, 20, [true]),
      ...session(10 - d, 1, [false]),
    ]).flat();
    expect(patterns(games).map((p) => [p.label, p.verdict])).toEqual([
      ["Midnight to 5 a.m.", "worse"],
      ["Evenings (18–24)", "better"],
    ]);
  });

  test("says a split once when the cold games end where the long session starts", () => {
    // Two wins then two losses, every evening: the first two games and game three on are the same split.
    const games = evenings([true, true, false, false]);
    const labels = patterns(games).map((p) => [p.label, p.verdict]);
    expect(labels).toContainEqual(["Game 3 and later", "worse"]);
    expect(labels.map(([label]) => label)).not.toContain("First 2 games of a session");
  });

  test("calls nothing on a gap chance alone makes often, however wide it looks", () => {
    // 5 of 14 after a loss against 25 of 40: 36% against 63%, and one time in eight by chance.
    expect(verdict({ games: 14, wins: 5, otherGames: 40, otherWins: 25 })).toBe("same");
    expect(verdict({ games: 28, wins: 10, otherGames: 80, otherWins: 50 }), "twice the games tell").toBe("worse");
    // The most telling of three slices tried has to be three times as sure.
    const split = { games: 20, wins: 6, otherGames: 40, otherWins: 24 };
    expect([verdict(split), verdict({ ...split, tried: 3 })]).toEqual(["worse", "same"]);
    expect(verdict({ games: 9, wins: 0, otherGames: 40, otherWins: 40 }), "too few games to say").toBeNull();
  });

  test("looks for where the player wins more as it does for where they win less", () => {
    // A loss is always answered with a win.
    const bouncesBack = Array.from({ length: 10 }, (_, d) => session(10 - d, 18, [true, false, true, false])).flat();
    expect(patterns(bouncesBack).map((p) => [p.label, p.verdict])).toContainEqual(["After a loss", "better"]);
  });

  test("the chance of a split is the same whichever side is asked, and certain for an even one", () => {
    expect(chance(5, 14, 25, 40)).toBeCloseTo(0.1198, 4);
    expect(chance(25, 40, 5, 14)).toBeCloseTo(0.1198, 4);
    expect(chance(0, 10, 10, 10)).toBeCloseTo(2 / 184_756, 9);
    expect(chance(5, 10, 5, 10)).toBe(1);
  });
});
