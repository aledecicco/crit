import { describe, expect, it } from "vitest";
import { BEFORE_FIGHT, FIGHT_GAP, FIGHT_REACH, fightRecord, fights, lostAfter, winner, wonText } from "./fights";
import { kills } from "./testing/timelines";
import type { TeamKill } from "./types";

const kill = (at: number, ours: boolean, who: number[], spot: TeamKill["spot"] = null, mine = false): TeamKill => ({
  at,
  ours,
  mine,
  who,
  spot,
});

describe("fights", () => {
  it("are three kills or more with no long wait between two of them", () => {
    const found = fights([
      // Out of order, as nothing promises one.
      ...kills(400, [true, false]),
      ...kills(300, [true, true, false, true]),
      ...kills(600, [true]),
      ...kills(600 + FIGHT_GAP / 1000 + 1, [true]),
      ...kills(600 + (2 * FIGHT_GAP) / 1000 + 2, [true]),
    ]);
    expect(found, "a pick of two and kills apart are no fight").toEqual([
      { at: 300_000, end: 303_000, ours: 3, theirs: 1, mine: false },
    ]);
    expect(fights([])).toEqual([]);
  });

  it("keeps two skirmishes at once apart when no player is in both and they are far on the map", () => {
    const top: TeamKill["spot"] = [2_000, 12_000];
    const bot: TeamKill["spot"] = [12_000, 2_000];
    const found = fights([
      kill(100_000, true, [6, 1], top),
      kill(101_000, false, [4, 9, 10], bot),
      kill(102_000, true, [7, 1, 2], top),
      kill(103_000, false, [5, 9], bot),
      kill(104_000, true, [8, 2], top, true),
      kill(105_000, true, [9, 4], bot),
    ]);
    expect(found).toEqual([
      { at: 100_000, end: 104_000, ours: 3, theirs: 0, mine: true },
      { at: 101_000, end: 105_000, ours: 1, theirs: 2, mine: false },
    ]);
  });

  it("joins kills with nobody in common when they fell in one place, and two fights a kill belongs to", () => {
    const near: TeamKill["spot"] = [5_000, 5_000 + FIGHT_REACH];
    const here = fights([
      kill(1_000, true, [6, 1], [5_000, 5_000]),
      kill(2_000, false, [2, 7], near),
      kill(3_000, true, [8, 3], near),
    ]);
    expect(here).toEqual([{ at: 1_000, end: 3_000, ours: 2, theirs: 1, mine: false }]);

    // Two pairs apart, then one player gets a kill in each: it was one fight.
    const joined = fights([
      kill(1_000, true, [6, 1]),
      kill(2_000, true, [7, 2]),
      kill(3_000, false, [1, 8]),
      kill(4_000, false, [2, 8]),
    ]);
    expect(joined).toEqual([{ at: 1_000, end: 4_000, ours: 2, theirs: 2, mine: false }]);
  });

  it("goes by the players alone where the game does not say where a kill was", () => {
    const apart = [kill(1_000, true, [6, 1]), kill(2_000, true, [7, 2]), kill(3_000, true, [8, 3])];
    expect(fights(apart), "three kills with nobody in common and no place").toEqual([]);
    expect(fights(apart.map((k) => ({ ...k, spot: [1, 1] as [number, number] }))).length).toBe(1);
  });

  it("says who won one, and how", () => {
    const [won, lost, even] = [
      { at: 0, end: 0, ours: 4, theirs: 1, mine: false },
      { at: 0, end: 0, ours: 0, theirs: 3, mine: false },
      { at: 0, end: 0, ours: 2, theirs: 2, mine: false },
    ];
    expect([winner(won), winner(lost), winner(even)]).toEqual(["ours", "theirs", "even"]);
    expect([wonText(won), wonText(lost), wonText(even)]).toEqual([
      "won a fight, 4 kills for 1",
      "won a fight, 3 kills for none",
      "a fight, 2 kills each",
    ]);
  });
});

describe("lostAfter", () => {
  const lost = { at: 100_000, end: 110_000, ours: 1, theirs: 3, mine: false };
  const won = { at: 300_000, end: 310_000, ours: 3, theirs: 0, mine: true };

  it("finds the fight the team lost that began with a death or shortly after it", () => {
    expect(lostAfter(99, [won, lost]), "the death was the fight's first kill").toBe(lost);
    expect(lostAfter(100 - BEFORE_FIGHT / 1000, [lost]), "as long before as still stands beside it").toBe(lost);
    expect(lostAfter(100 - BEFORE_FIGHT / 1000 - 1, [lost])).toBeNull();
    expect(lostAfter(105, [lost]), "a death inside the fight did not come before it").toBeNull();
    expect(lostAfter(299, [won]), "a fight won is no loss").toBeNull();
  });
});

describe("fightRecord", () => {
  it("counts the fights the team won with the player in them and without, even ones for neither", () => {
    const record = fightRecord([
      [...kills(100, [true, true, true], { mine: true }), ...kills(200, [false, false, false])],
      [...kills(100, [true, false, false, false], { mine: true }), ...kills(200, [true, false, true, false])],
      [...kills(100, [true, true, true])],
      null,
    ]);
    expect(record).toEqual({ with: { won: 1, of: 2 }, without: { won: 1, of: 2 } });
  });
});
