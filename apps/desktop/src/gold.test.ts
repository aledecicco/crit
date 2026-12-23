import { describe, expect, it } from "vitest";
import { FIGHT_GAP, fights, goldGraph, leadText, MARK_SPAN } from "./gold";
import { timeline } from "./testing/timelines";
import type { TeamKill, TimelineEvent } from "./types";

/** Kills a second apart from `seconds`, each for the player's team or not. */
const kills = (seconds: number, ...ours: boolean[]): TeamKill[] =>
  ours.map((mine, i) => ({ at: (seconds + i) * 1000, ours: mine }));
const monster = (seconds: number, name: string, ours: boolean): TimelineEvent => ({
  kind: "monster",
  at: seconds * 1000,
  monster: name,
  ours,
});
const building = (seconds: number, ours: boolean, inhibitor?: boolean): TimelineEvent => ({
  kind: "building",
  at: seconds * 1000,
  ours,
  inhibitor,
});

describe("fights", () => {
  it("are three kills or more with no long wait between two of them", () => {
    const found = fights([
      // Out of order, as nothing promises one.
      ...kills(400, true, false),
      ...kills(300, true, true, false, true),
      { at: 302_000 + FIGHT_GAP, ours: false },
      { at: 600_000, ours: true },
      { at: 600_000 + FIGHT_GAP + 1, ours: true },
      { at: 600_000 + 2 * FIGHT_GAP + 2, ours: true },
    ]);
    expect(found, "a pick of two and kills apart are no fight").toEqual([{ at: 300_000, ours: 3, theirs: 2 }]);
    expect(fights([])).toEqual([]);
  });
});

describe("goldGraph", () => {
  it("draws the lead from level at the start to the game's last second", () => {
    const graph = goldGraph(timeline({ duration: 170, gold_lead: [200, -400, 900] }));
    expect(graph?.lead).toEqual([
      [0, 0],
      [60, 200],
      [120, -400],
      [170, 900],
    ]);
    expect(graph?.end).toBe(170);
    expect(graph?.marks).toEqual([]);
    expect(goldGraph(timeline({ gold_lead: [100] })), "one minute is no line").toBeNull();
  });

  it("marks what each team did, a fight and what followed it as one mark", () => {
    const graph = goldGraph(
      timeline({
        kills: [
          ...kills(600, true, true, true, false),
          ...kills(900, false, false, false),
          ...kills(1200, true, false, true, false),
        ],
        events: [
          { kind: "ward", at: 1 },
          monster(630, "DRAGON", true),
          building(640, true),
          building(600 + MARK_SPAN / 1000 + 1, true, true),
          monster(700, "HORDE", false),
          monster(701, "HORDE", false),
          monster(5000, "BARON_NASHOR", false),
        ],
      }),
    );
    expect(graph?.marks).toEqual([
      {
        at: 600,
        side: "ours",
        glyphs: ["fight", "monster", "tower"],
        text: "10:00 · Your team won a fight, 3 kills for 1, and took a dragon and a tower.",
      },
      { at: 661, side: "ours", glyphs: ["inhibitor"], text: "11:01 · Your team took an inhibitor." },
      { at: 700, side: "theirs", glyphs: ["monster"], text: "11:40 · The enemy took 2 voidgrubs." },
      { at: 900, side: "theirs", glyphs: ["fight"], text: "15:00 · The enemy won a fight, 3 kills for none." },
      { at: 1200, side: "even", glyphs: ["fight"], text: "20:00 · A fight, 2 kills each." },
      // Riot's record can run past the game's length: the mark stays on the chart.
      { at: 1800, side: "theirs", glyphs: ["monster"], text: "30:00 · The enemy took Baron." },
    ]);
  });

  it("has no fights from a game kept before every kill was", () => {
    const graph = goldGraph(timeline({ kills: null, events: [building(300, false)] }));
    expect(graph?.marks.map((mark) => mark.text)).toEqual(["5:00 · The enemy took a tower."]);
  });
});

describe("leadText", () => {
  it("says who is ahead and by how much", () => {
    expect([leadText(2340.4), leadText(-1200), leadText(0)]).toEqual([
      "Your team 2,340 gold ahead",
      "The enemy 1,200 gold ahead",
      "Level",
    ]);
  });
});
