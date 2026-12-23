import { describe, expect, it } from "vitest";
import { recorded, withSteals } from "./recorded";
import { death, game } from "./testing/games";
import { kills, timeline } from "./testing/timelines";
import type { Moment, Objective } from "./types";

const taken = (at: number, objective: Objective, ours: boolean, stolen = false, count = 1): Moment => ({
  kind: "objective",
  at,
  objective,
  ours,
  stolen,
  count,
});

describe("recorded", () => {
  it("reads a game's kills, takedowns, deaths and objectives from what it showed as it was played", () => {
    const fought = kills(600, [true, true, false]);
    const t = recorded(
      game({
        seconds: 1500,
        won: null,
        deaths: [death({ at: 420 })],
        team_kills: fought,
        feed: [
          { kind: "kill", at: 200, victim: "Zed", streak: 1, ace: false },
          { kind: "assist", at: 260, victim: "Zed" },
          taken(300, "voidgrub", true, false, 2),
          taken(500, "ocean_dragon", false, true),
          taken(700, "tower", true),
          taken(800, "inhibitor", false),
          taken(900, "dragon", true),
        ],
      }),
    );
    expect(t).toMatchObject({ duration: 1500, win: false, gold_lead: [], kills: fought, role: "MIDDLE" });
    expect(t?.events).toEqual([
      { kind: "kill", at: 200_000, x: 0, y: 0 },
      { kind: "assist", at: 260_000, x: 0, y: 0 },
      { kind: "monster", at: 300_000, monster: "HORDE", dragon: null, ours: true, stolen: false },
      { kind: "monster", at: 300_000, monster: "HORDE", dragon: null, ours: true, stolen: false },
      { kind: "death", at: 420_000, x: 0, y: 0, killer: null },
      { kind: "monster", at: 500_000, monster: "DRAGON", dragon: "WATER_DRAGON", ours: false, stolen: true },
      { kind: "building", at: 700_000, ours: true, inhibitor: false },
      { kind: "building", at: 800_000, ours: false, inhibitor: true },
      { kind: "monster", at: 900_000, monster: "DRAGON", dragon: null, ours: true, stolen: false },
    ]);
  });

  it("is nothing for a game recorded before Crit kept its kills and its feed", () => {
    expect(recorded(game())).toBeNull();
    expect(recorded(game({ feed: [] }))?.kills).toBeNull();
    expect(recorded(game({ team_kills: [], deaths: [death()] }))?.events.length).toBe(1);
  });
  it("draws the gold from what the game showed when asked, the same every time", () => {
    const won = game({
      seconds: 600,
      won: true,
      team_kills: kills(100, [true, true, true]),
      feed: [taken(200, "baron", true), taken(300, "tower", true)],
    });
    const gold = recorded(won, true)?.gold_lead ?? [];
    expect(gold.length).toBe(10);
    expect(gold).toEqual(recorded(won, true)?.gold_lead);
    // Three kills, then Baron, then a tower: more than the farm between them can take back.
    expect(gold[2]).toBeGreaterThan(300);
    expect((gold[3] ?? 0) - (gold[2] ?? 0)).toBeGreaterThan(1200);
    expect(gold[9]).toBeGreaterThan(2000);
    const lost = recorded(game({ seconds: 600, won: false, deaths: [death({ at: 30 })] }), true)?.gold_lead ?? [];
    expect(lost.length).toBe(10);
    expect(lost[0]).toBeLessThan(0);
    // The gold the client's match history gave the game is the game's, asked for or not.
    const kept = game({ seconds: 120, gold_lead: [150, -400] });
    expect(recorded(kept)?.gold_lead).toEqual([150, -400]);
    expect(recorded(kept, true)?.gold_lead).toEqual([150, -400]);
  });
});

describe("withSteals", () => {
  it("marks in Riot's record the monsters Crit saw stolen, by team, monster and time", () => {
    const t = timeline({
      events: [
        { kind: "monster", at: 503_000, monster: "DRAGON", ours: false, dragon: "WATER_DRAGON" },
        { kind: "monster", at: 900_000, monster: "DRAGON", ours: false, dragon: "WATER_DRAGON" },
        { kind: "monster", at: 1_201_000, monster: "BARON_NASHOR", ours: false },
        { kind: "ward", at: 1_201_000 },
      ],
    });
    const seen = game({ feed: [taken(500, "ocean_dragon", false, true), taken(1200, "baron", true, true)] });
    expect(withSteals(t, seen).events.map((e) => (e.kind === "monster" ? e.stolen === true : null))).toEqual([
      true,
      false,
      false,
      null,
    ]);
    expect(withSteals(t, game({ feed: [taken(500, "ocean_dragon", false)] })), "nothing stolen").toBe(t);
  });
});
