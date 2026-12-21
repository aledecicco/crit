import { describe, expect, test } from "vitest";
import { dayOf, days } from "./days";
import type { GameLine } from "./gameline";

/** Local time on a day of December 2026. */
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();

/** A half-hour game that started then. */
const line = (startedAt: number, more: Partial<GameLine> = {}) =>
  ({ endedAt: startedAt + 1_800_000, seconds: 1800, won: true, remake: false, ...more }) as GameLine;

describe("days", () => {
  test("a game begun after midnight belongs with the evening before it", () => {
    expect(dayOf(at(20, 2))).toBe(at(19, 0));
    expect(dayOf(at(20, 4, 59))).toBe(at(19, 0));
    expect(dayOf(at(20, 5))).toBe(at(20, 0));
    expect(dayOf(at(20, 23, 59))).toBe(at(20, 0));
  });

  test("heads each day at its first game with that day's record", () => {
    const lines = [
      line(at(21, 18)),
      line(at(21, 14), { won: false }),
      // Ended after midnight, and one begun after it: still Sunday's play.
      line(at(21, 1), { won: false }),
      line(at(20, 23, 50)),
      line(at(20, 22), { remake: true, won: false }),
      line(at(20, 21), { won: null }),
      line(at(16, 12), { won: false }),
      line(new Date(2025, 11, 30, 12).getTime()),
    ];
    const heads = days(lines, at(21, 20));

    expect(lines.map((l) => heads.get(l) ?? null)).toEqual([
      { label: "Today", wins: 1, losses: 1 },
      null,
      { label: "Yesterday", wins: 1, losses: 1 },
      null,
      null,
      null,
      { label: "Wed, Dec 16", wins: 0, losses: 1 },
      { label: "Tue, Dec 30, 2025", wins: 1, losses: 0 },
    ]);
  });

  test("the day turns with the late night, not at midnight", () => {
    const evening = line(at(20, 22));
    expect(days([evening], at(21, 3)).get(evening)?.label).toBe("Today");
    expect(days([evening], at(21, 6)).get(evening)?.label).toBe("Yesterday");
  });
});
