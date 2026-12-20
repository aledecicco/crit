import { describe, expect, test } from "vitest";
import { leanOf } from "./lean";
import { verdict } from "./review";
import { catalog } from "./testing/fixtures";
import { death } from "./testing/games";
import type { StatsSnapshot } from "./types";

const name = (slug: string) => (slug === "MonkeyKing" ? "Wukong" : slug);

// Ahri (103) deals mostly magic damage in ranked games, Wukong (62) mostly physical.
const snapshot: StatsSnapshot = {
  patch: "16.23",
  rank: "ALL",
  total_matches: 10_000,
  bans: [],
  rows: [
    { champion: 103, role: "MIDDLE", games: 900, wins: 450, damage: [1_000, 18_000, 1_000] },
    { champion: 62, role: "TOP", games: 900, wins: 450, damage: [17_000, 2_000, 1_000] },
  ],
};

describe("leanOf", () => {
  test("is the type most of the damage of those credited is, when it leans one way", () => {
    expect(leanOf(death({ by: ["Ahri"] }), catalog, snapshot)).toBe("magic");
    expect(leanOf(death({ by: ["MonkeyKing"] }), catalog, snapshot)).toBe("physical");
    expect(leanOf(death({ by: ["Ahri", "MonkeyKing"] }), catalog, snapshot), "mixed").toBeNull();
    expect(leanOf(death({ by: ["Nobody"] }), catalog, snapshot), "not on record").toBeNull();
    expect(leanOf(death(), catalog, snapshot), "a death kept before Crit recorded who").toBeNull();
  });
});

describe("verdict with the damage's type", () => {
  const late = { at: 900, level: 11, killer: "Ahri", by: ["Ahri"] };

  test("a death to damage the player had no resist against is put down to the resist", () => {
    expect(verdict(death({ ...late, magic_resist: 45, armor: 120 }), name, { lean: "magic" })).toEqual({
      cause: "resist",
      reason: "45 magic resist",
      advice: "Their damage is mostly magic and you had 45 magic resist. Buy some.",
    });
    expect(verdict(death({ ...late, armor: 80 }), name, { lean: "physical" })?.reason).toBe("80 armor");
  });

  test("says nothing of it with the resist bought, early on, or when it was not recorded", () => {
    const duel = (d: Parameters<typeof death>[0], lean: "magic" | "physical" = "magic") =>
      verdict(death(d), name, { lean })?.cause;
    expect(duel({ ...late, magic_resist: 90 })).toBe("duel");
    expect(duel({ ...late, at: 400, magic_resist: 40 })).toBe("duel");
    expect(duel({ ...late })).toBe("duel");
    // The reasons the scoreboard gives come first.
    expect(duel({ ...late, magic_resist: 40, enemies: 3 })).toBe("outnumbered");
  });
});
