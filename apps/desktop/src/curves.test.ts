import { describe, expect, test } from "vitest";
import { curves, evolution, points, rateText, stepText } from "./curves";
import { game } from "./testing/games";

/** Noon on a day of January 2026; the 5th is a Monday. */
const noon = (day: number) => new Date(2026, 0, day, 12).getTime();
const midnight = (day: number) => new Date(2026, 0, day).getTime();

describe("evolution", () => {
  test("is the record up to the end of each day, from the fifth game on", () => {
    const results = [
      ...[true, true, false, false].map((won) => ({ at: noon(5), won })),
      ...[true, true].map((won) => ({ at: noon(6), won })),
      { at: noon(9), won: false },
    ];
    expect(evolution(results.slice(0, 4)).steps).toEqual([]);
    const line = evolution(results.toReversed());
    expect(line).toEqual({
      by: "day",
      steps: [
        { at: midnight(6), wins: 4, games: 6 },
        { at: midnight(9), wins: 4, games: 7 },
      ],
    });
    expect(points(line)).toEqual([
      [midnight(6), 4 / 6],
      [midnight(9), 4 / 7],
    ]);
  });

  test("keeps a game of the late night with the evening before it", () => {
    const results = [
      ...Array(5).fill({ at: noon(5), won: true }),
      { at: new Date(2026, 0, 6, 2).getTime(), won: false },
    ];
    expect(evolution(results).steps).toEqual([{ at: midnight(5), wins: 5, games: 6 }]);
  });

  test("steps by week once the games span eight of them", () => {
    const results = [
      ...Array(5).fill({ at: noon(6), won: true }),
      { at: noon(8), won: false },
      { at: noon(5 + 56), won: false },
      { at: noon(5 + 58), won: true },
    ];
    expect(evolution(results)).toEqual({
      by: "week",
      steps: [
        { at: midnight(5), wins: 5, games: 6 },
        { at: midnight(5 + 56), wins: 6, games: 8 },
      ],
    });
  });

  test("says the record a day or week ended on", () => {
    expect(rateText(0.6)).toBe("60%");
    const steps = [{ at: midnight(5), wins: 5, games: 6 }];
    expect(stepText({ by: "day", steps }, 0, noon(6))).toBe("83% · 5W 1L · Yesterday");
    expect(stepText({ by: "day", steps }, 0, noon(9))).toBe("83% · 5W 1L · Mon, Jan 5");
    expect(stepText({ by: "week", steps }, 0, noon(20))).toBe("83% · 5W 1L · Week of Jan 5");
    expect(stepText({ by: "day", steps }, 1, noon(6))).toBeUndefined();
  });
});

describe("curves", () => {
  const played = (champion: string, results: (boolean | null)[], role: "MIDDLE" | "UTILITY" | null = "MIDDLE") =>
    results.map((won, i) => game({ champion, role, ended_at: noon(5 + i), won }));

  test("follows each champion over time, most played first", () => {
    const games = [
      ...played("Ahri", [false, false, false, true, true, true, true]),
      ...played("Zed", [true, true, true]),
    ];
    expect(curves([...games].reverse())).toEqual([
      {
        champion: "Ahri",
        role: "MIDDLE",
        games: 7,
        wins: 4,
        line: {
          by: "day",
          steps: [
            { at: midnight(9), wins: 2, games: 5 },
            { at: midnight(10), wins: 3, games: 6 },
            { at: midnight(11), wins: 4, games: 7 },
          ],
        },
      },
      { champion: "Zed", role: "MIDDLE", games: 3, wins: 3, line: { by: "day", steps: [] } },
    ]);
  });

  test("leaves a game with no result out of the line", () => {
    const games = played("Ahri", [true, null, true, false, true, true], null);
    expect(curves([...games].reverse())[0]?.line.steps).toEqual([{ at: midnight(10), wins: 4, games: 5 }]);
  });
});
