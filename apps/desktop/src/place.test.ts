import { describe, expect, test } from "vitest";
import { placeOf, places } from "./place";
import { verdict } from "./review";
import { death, game } from "./testing/games";
import { timeline } from "./testing/timelines";

const name = (slug: string) => (slug === "MonkeyKing" ? "Wukong" : slug);

describe("placeOf", () => {
  test("reads a spot from the side of who died there", () => {
    // The red side's blue buff: the enemy's jungle for a blue player, their own for a red one.
    expect(placeOf(11_000, 7_000, true)).toBe("jungle");
    expect(placeOf(11_000, 7_000, false)).toBeNull();
    // The dragon pit sits in the river for both.
    expect(placeOf(9_800, 4_400, true)).toBe("river");
    expect(placeOf(9_800, 4_400, false)).toBe("river");
    // Middle lane, by the red side's outer turret: under their turrets for blue alone.
    expect(placeOf(9_200, 9_000, true)).toBe("turrets");
    expect(placeOf(9_200, 9_000, false)).toBeNull();
    // A lane short of their turrets, and a spot Riot does not give, say nothing.
    expect(placeOf(7_400, 7_400, true)).toBeNull();
    expect(placeOf(0, 0, true)).toBeNull();
  });
});

describe("places", () => {
  const line = (me: boolean) => ({ me }) as never;
  const blue = { ...game(), deaths: [death({ at: 420 }), death({ at: 900 })] };
  const sided = (mine: 0 | 1) => ({
    ...blue,
    teams: [
      { won: null, players: [line(mine === 0)] },
      { won: null, players: [line(mine === 1)] },
    ] as never,
  });
  const told = timeline({
    events: [
      { kind: "death", at: 421_300, x: 11_000, y: 7_000, killer: null },
      { kind: "kill", at: 900_000, x: 11_000, y: 7_000 },
    ],
  });

  test("places each death Riot's record has near the game's own time, from the player's side", () => {
    expect([...places(sided(0), told)]).toEqual([[420, "jungle"]]);
    expect(places(sided(1), told).size, "their own jungle on the red side").toBe(0);
    expect(places(blue, told).size, "no scoreboard to say the side").toBe(0);
    expect(places(sided(0), null).size).toBe(0);
  });
});

describe("verdict with a place", () => {
  test("on their ground, outnumbered or alone, where it happened is what to change", () => {
    expect(verdict(death({ enemies: 3 }), name, { place: "jungle" })).toMatchObject({
      cause: "outnumbered",
      reason: "Caught in their jungle",
      advice: "3 of them, in their jungle. Go that deep with your team, or with wards down.",
    });
    expect(verdict(death(), name, { place: "turrets" })).toMatchObject({
      cause: "duel",
      reason: "Caught under their turrets",
      advice: "Alone under their turrets. Go that deep with your team, or with wards down.",
    });
    // The river is nobody's ground, and other reasons stand as they are.
    expect(verdict(death({ enemies: 2 }), name, { place: "river" })?.reason).toBe("Caught by 2");
    expect(verdict(death({ killer_level: 11, level: 8 }), name, { place: "jungle" })?.cause).toBe("levels");
  });
});
