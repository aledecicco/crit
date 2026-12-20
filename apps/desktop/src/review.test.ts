import { describe, expect, test } from "vitest";
import { causes, pattern, verdict } from "./review";
import { death } from "./testing/games";

const name = (slug: string) => (slug === "MonkeyKing" ? "Wukong" : slug);
const texts = (d: Parameters<typeof causes>[0]) => causes(d, name).map((c) => c.text);

describe("causes", () => {
  test("names what the scoreboard showed, most telling first", () => {
    expect(texts(death({ enemies: 3, killer_level: 11, level: 8, unspent_gold: 1840 }))).toEqual([
      "3 enemies on you",
      "Wukong was 3 levels up",
      "1,840 gold unspent",
    ]);
  });

  test("a fair one-on-one is a lost duel, and a turret is no champion", () => {
    expect(texts(death())).toEqual(["Lost a duel to Wukong"]);
    expect(texts(death({ killer: null, killer_level: null, enemies: 0 }))).toEqual(["Killed by a turret or monster"]);
  });

  test("small gaps say nothing", () => {
    expect(texts(death({ enemies: 2, killer_level: 9, level: 8, unspent_gold: 1299 }))).toEqual(["2 enemies on you"]);
  });
});

describe("verdict", () => {
  const of = (d: Parameters<typeof verdict>[0]) => verdict(d, name);

  test("puts a death down to its most telling cause, and says what to do about it", () => {
    expect(of(death({ enemies: 3, killer_level: 11, level: 8, unspent_gold: 1840 }))).toEqual({
      cause: "outnumbered",
      reason: "Caught by 3",
      advice: "3 of them, and Wukong 3 levels up. Wait for your team.",
    });
    expect(of(death({ enemies: 2 }))?.advice).toBe("2 of them were there. Check the map before you go in.");
    expect(of(death({ killer_level: 10, level: 8 }))).toEqual({
      cause: "levels",
      reason: "2 levels down",
      advice: "Wukong was level 10 to your 8. Farm back before you fight them.",
    });
    expect(of(death({ unspent_gold: 2100 }))).toEqual({
      cause: "unspent",
      reason: "2,100 gold unspent",
      advice: "You fought with 2,100 gold unspent. Back and buy first.",
    });
  });

  test("a lost duel is read by the levels it was fought at", () => {
    expect(of(death())).toMatchObject({
      reason: "Lost the duel",
      advice: "Even in levels. Start it once Wukong has used what they win with.",
    });
    expect(of(death({ killer_level: 9 }))?.advice).toBe("Wukong was a level up. Wait for the level, or for help.");
    expect(of(death({ killer_level: 7 }))?.advice).toBe(
      "You were a level up and lost it. Check what Wukong has built.",
    );
    expect(of(death({ killer_level: 5 }))?.advice).toContain("You were 3 levels up and lost it.");
  });

  test("a turret or monster is no champion, and a death nothing explains has no verdict", () => {
    expect(of(death({ killer: null, killer_level: null, enemies: 0 }))).toMatchObject({
      cause: "structure",
      reason: "Turret or monster",
    });
    expect(of(death({ killer: null, killer_level: null, enemies: 1 }))).toBeNull();
  });
});

describe("pattern", () => {
  test("is the cause behind most deaths, once it repeats", () => {
    const caught = death({ enemies: 3 });
    expect(pattern([caught, death(), caught])).toEqual({ cause: "outnumbered", count: 2 });
    expect(pattern([caught, death()])).toBeNull();
    expect(pattern([])).toBeNull();
  });
});
