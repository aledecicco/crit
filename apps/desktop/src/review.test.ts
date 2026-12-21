import { describe, expect, test } from "vitest";
import { causes, PATTERN_TEXT, pattern, verdict } from "./review";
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

  test("puts a death down to its most telling cause, as a fact and never as what to do", () => {
    expect(of(death({ enemies: 3, killer_level: 11, level: 8, unspent_gold: 1840 }))).toEqual({
      cause: "outnumbered",
      reason: "Caught by 3",
    });
    expect(of(death({ killer_level: 10, level: 8 }))).toEqual({ cause: "levels", reason: "2 levels down" });
    expect(of(death({ unspent_gold: 2100 }))).toEqual({ cause: "unspent", reason: "2,100 gold unspent" });
  });

  test("a lost duel is read by the levels it was fought at, and as an early one before 5:00", () => {
    expect(of(death())).toEqual({ cause: "duel", reason: "Lost the duel" });
    expect(of(death({ killer_level: 9 }))?.reason).toBe("Lost the duel a level down");
    expect(of(death({ killer_level: 7 }))?.reason).toBe("Lost the duel a level up");
    expect(of(death({ killer_level: 5 }))?.reason).toBe("Lost the duel 3 levels up");
    expect(of(death({ at: 190 }))?.reason).toBe("Lost an early duel");
  });

  test("reads what the scoreboard showed of the teams: teammates down, and a killer well ahead", () => {
    // Two or more of the team dead comes before everything else.
    expect(of(death({ enemies: 3, allies_dead: 3, killer_level: 11, level: 8 }))).toEqual({
      cause: "teamdown",
      reason: "3 of your team down",
    });
    expect(of(death({ allies_dead: 1 }))?.cause, "one down is not the reason").toBe("duel");
    // A killer five kills up, and four over their deaths, is ahead: said before the gold and the duel.
    expect(of(death({ killer_score: [8, 1], unspent_gold: 2100 }))).toEqual({ cause: "fed", reason: "Wukong was 8/1" });
    expect(of(death({ killer_score: [5, 4] }))?.cause).toBe("duel");
    expect(texts(death({ enemies: 2, allies_dead: 2, killer_score: [9, 2] }))).toEqual([
      "2 of your team were dead",
      "2 enemies on you",
      "Wukong was 9/2",
    ]);
    expect(pattern([death({ allies_dead: 2 }), death({ allies_dead: 4 })])).toEqual({ cause: "teamdown", count: 2 });
  });

  test("a turret or monster is no champion, and a death nothing explains has no verdict", () => {
    expect(of(death({ killer: null, killer_level: null, enemies: 0 }))).toEqual({
      cause: "structure",
      reason: "Turret or monster",
    });
    expect(of(death({ killer: null, killer_level: null, enemies: 1 }))).toBeNull();
  });

  test("says what most deaths had in common as a count, without telling the player what to do", () => {
    for (const text of Object.values(PATTERN_TEXT)) expect(text(3)).toMatch(/^3 deaths (came|were) [^.]+\.$/);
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
