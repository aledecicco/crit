import { describe, expect, test } from "vitest";
import { curves, rateText, rollingRates } from "./curves";
import { game } from "./testing/games";

describe("rollingRates", () => {
  test("reads every game until there are ten, then the latest ten", () => {
    expect(rollingRates([true, true, false, false])).toEqual([]);
    expect(rollingRates([true, true, false, false, true])).toEqual([0.6]);
    const lostThenWon = [...Array(10).fill(false), ...Array(10).fill(true)];
    const rates = rollingRates(lostThenWon);
    expect(rates).toHaveLength(16);
    expect(rates[5]).toBe(0);
    expect(rates[10]).toBe(0.5);
    expect(rates.at(-1)).toBe(1);
  });

  test("says the game a point stands at", () => {
    expect(rateText(0.6)).toBe("60%");
  });
});

describe("curves", () => {
  const played = (champion: string, results: (boolean | null)[], role: "MIDDLE" | "UTILITY" | null = "MIDDLE") =>
    results.map((won, i) => game({ champion, role, ended_at: i, won }));

  test("follows each champion in play order, most played first", () => {
    const games = [
      ...played("Ahri", [false, false, false, true, true, true, true]),
      ...played("Zed", [true, true, true]),
    ];
    expect(curves([...games].reverse())).toEqual([
      { champion: "Ahri", role: "MIDDLE", games: 7, wins: 4, rates: [0.4, 0.5, 4 / 7], ats: [4, 5, 6] },
      { champion: "Zed", role: "MIDDLE", games: 3, wins: 3, rates: [], ats: [] },
    ]);
  });

  test("leaves a game with no result out of the line", () => {
    const games = played("Ahri", [true, null, true, false, true, true], null);
    expect(curves([...games].reverse())).toEqual([
      { champion: "Ahri", role: null, games: 6, wins: 4, rates: [0.8], ats: [5] },
    ]);
  });
});
