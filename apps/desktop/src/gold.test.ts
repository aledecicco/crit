import { describe, expect, it } from "vitest";
import { goldGraph, leadText, MARK_SPAN, pins, shaped } from "./gold";
import { events, kills, timeline } from "./testing/timelines";
import type { TimelineEvent } from "./types";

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
    expect(goldGraph(timeline({ gold_lead: [100] })), "one minute is no line, and nothing happened").toBeNull();
  });

  it("marks what each team did, a fight and what followed it as one mark", () => {
    const graph = goldGraph(
      timeline({
        kills: [
          ...kills(600, [true, true, true, false]),
          ...kills(900, [false, false, false]),
          ...kills(1200, [true, false, true, false]),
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
    expect(graph?.marks.map(({ label: _, told: __, ...mark }) => mark)).toEqual([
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

describe("goldGraph without Riot's record", () => {
  it("has the marks alone, over the game's length, and is nothing with neither", () => {
    const graph = goldGraph(
      timeline({
        duration: 1500,
        gold_lead: [],
        kills: kills(600, [true, true, true]),
        events: [
          { ...monster(900, "BARON_NASHOR", true), stolen: true } as TimelineEvent,
          building(905, true),
          { ...monster(1200, "DRAGON", false), stolen: true } as TimelineEvent,
        ],
      }),
    );
    expect(graph?.lead).toEqual([]);
    expect(graph?.end).toBe(1500);
    expect(graph?.marks.map((mark) => mark.text)).toEqual([
      "10:00 · Your team won a fight, 3 kills for none.",
      "15:00 · Your team took a tower, and stole Baron.",
      "20:00 · The enemy stole a dragon.",
    ]);
    // A steal has its own sign, beside the tower taken with it.
    expect(graph?.marks.map((mark) => mark.glyphs)).toEqual([["fight"], ["steal", "tower"], ["steal"]]);
    expect(goldGraph(timeline({ gold_lead: [], events: [] }))).toBeNull();
    expect(goldGraph(timeline({ duration: 0, gold_lead: [], events: [building(1, true)] }))).toBeNull();
  });
});

describe("goldGraph's marks", () => {
  it("marks the player's multikills and the dragon that gave a team its soul", () => {
    const dragon = (at: number): TimelineEvent =>
      ({ ...monster(at, "DRAGON", true), dragon: "FIRE_DRAGON" }) as TimelineEvent;
    const graph = goldGraph(
      timeline({
        duration: 1800,
        gold_lead: [],
        kills: [],
        events: [...events("kill", 5, 3), ...events("kill", 8), dragon(600), dragon(900), dragon(1200), dragon(1500)],
      }),
    );
    expect(graph?.marks.map((mark) => [mark.glyphs, mark.text])).toEqual([
      [["sword"], "5:00 · You got a triple kill."],
      [["monster"], "10:00 · Your team took a dragon."],
      [["monster"], "15:00 · Your team took a dragon."],
      [["monster"], "20:00 · Your team took a dragon."],
      [["soul"], "25:00 · Your team took the Infernal Soul."],
    ]);
  });

  it("finds the marks that turned the game: the ones the gold moved most around, for the side that made them", () => {
    const graph = goldGraph(
      timeline({
        duration: 600,
        gold_lead: [0, 100, 1_500, 1_600, 1_700, 1_650, 200, 100, 150, 100],
        kills: kills(110, [true, true, true]),
        events: [
          monster(330, "BARON_NASHOR", false),
          { ...monster(500, "DRAGON", true), stolen: true } as TimelineEvent,
          building(540, true),
        ],
      }),
    );
    if (!graph) throw new Error("no graph");
    expect(pins(graph).map((pin) => [pin.mark.label, Math.round(pin.change), pin.turned])).toEqual([
      ["Fight 3–0", 1583, true],
      ["Baron", -1550, true],
      // The gold did not move for the team that made it: a point on the line, not a turn of the game.
      ["Stole Dragon · Tower", -17, false],
    ]);
    expect(pins({ ...graph, lead: [] })).toEqual([]);
  });
});

describe("shaped", () => {
  const minutes = [
    [0, 0],
    [60, 1000],
    [120, 400],
    [180, 600],
  ] as const;

  const rounded = (line: readonly (readonly [number, number])[]) => line.map(([x, y]) => [x, Math.round(y)]);

  it("bends the line where something happened, keeping each minute's own gold", () => {
    const line = shaped(minutes, [
      { at: 30, gold: 450 },
      { at: 150, gold: 450 },
      { at: 150, gold: 450 },
    ]);
    expect(rounded(line)).toEqual([
      [0, 0],
      // The first minute moved 1,000: 450 of it over the 20 seconds from the kill, the rest spread evenly.
      [30, 275],
      [50, 908],
      [60, 1000],
      [120, 400],
      // Two kills are worth more than the 200 the minute moved, so they bring no more than that.
      [150, 400],
      [170, 600],
      [180, 600],
    ]);
  });

  it("leaves a minute straight when its gold moved against what happened in it", () => {
    expect(shaped(minutes, [{ at: 90, gold: 450 }])).toEqual(minutes);
  });

  it("is drawn by the graph from the game's kills and objectives", () => {
    const graph = goldGraph(
      timeline({ duration: 120, gold_lead: [0, -2000], kills: kills(90, [false]), events: [building(100, false)] }),
    );
    const at = (x: number) => graph?.lead.filter((point) => point[0] === x).map((point) => Math.round(point[1]));
    expect(at(90)).toEqual([-475]);
    expect(at(100), "the kill half in as the tower starts").toEqual([-858]);
    expect(at(110)).toEqual([-1542]);
    expect(graph?.lead.at(-1)).toEqual([120, -2000]);
  });
});
