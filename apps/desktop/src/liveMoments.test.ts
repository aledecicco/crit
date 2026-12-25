import { describe, expect, test } from "vitest";
import { FIGHT_GAP } from "./fights";
import { against, fallen, kept, timeline } from "./liveMoments";
import { liveView } from "./testing/fixtures";
import { game } from "./testing/games";
import { kills } from "./testing/timelines";
import type { LiveTrack, Objective } from "./types";

const name = (slug: string) => (slug === "MonkeyKing" ? "Wukong" : slug);

describe("timeline", () => {
  test("puts the player's takedowns, deaths, objectives and items newest first, each with its side", () => {
    const lines = timeline(liveView(), name).map((e) => [e.at, e.tone, e.text, ...e.calls]);
    expect(lines).toEqual([
      [560, "theirs", "Lost a tower"],
      [540, "theirs", "Executed"],
      [500, "ours", "Killed Wukong", "Double kill", "Ace"],
      [480, "item", "Built Luden's Echo"],
      [420, "theirs", "Lost 3 voidgrubs"],
      [330, "theirs", "Killed by Wukong", "Caught by 2"],
      [300, "ours", "Stole Ocean Dragon"],
      [260, "ours", "Assist on Wukong"],
      [200, "ours", "Killed Wukong"],
    ]);
  });

  test("marks each line with its champion, item or objective, under a key that holds while the game runs", () => {
    const entries = timeline(liveView(), name);
    expect(entries.map((e) => e.mark.kind)).toEqual([
      "objective",
      "executed",
      "champion",
      "item",
      "objective",
      "champion",
      "objective",
      "champion",
      "champion",
    ]);
    const later = timeline(liveView({ at: 700, built: [] }), name);
    const keys = (all: typeof entries) => all.filter((e) => e.tone !== "item").map((e) => e.key);
    expect(keys(later)).toEqual(keys(entries));
    expect(new Set(keys(entries)).size).toBe(8);
  });

  test("tells each fight once it is over, at its last kill, with the kills of each side", () => {
    const fought = [
      ...kills(300, [true, true, false, true]),
      ...kills(400, [false, false, false]),
      ...kills(500, [true, false, true, false]),
    ];
    const view = liveView({ at: 504 + FIGHT_GAP / 1000 + 1, feed: [], deaths: [], built: [], kills: fought });
    const lines = timeline(view, name);
    expect(lines.map((l) => [l.at, l.tone, l.text, l.mark.kind, l.key])).toEqual([
      [503, "even", "Fight 2 for 2", "fight", "fight 500000"],
      [402, "theirs", "Lost a fight 0 for 3", "fight", "fight 400000"],
      [303, "ours", "Won a fight 3 for 1", "fight", "fight 300000"],
    ]);
    // A fight may not be over while another kill could still join it.
    const during = timeline({ ...view, at: 503 + FIGHT_GAP / 1000 }, name);
    expect(during.map((l) => l.text)).toEqual(["Lost a fight 0 for 3", "Won a fight 3 for 1"]);
    expect(timeline({ ...view, mode: "aram" }, name), "a game without lanes is one long fight").toEqual([]);
  });

  test("says a steal as one from either side, and names the dragon that gave a team its soul", () => {
    const taken = (at: number, objective: Objective, ours: boolean, stolen = false) =>
      ({ kind: "objective", at, objective, ours, stolen, count: 1 }) as const;
    const view = liveView({
      deaths: [],
      built: [],
      feed: [
        taken(300, "infernal_dragon", true),
        taken(600, "cloud_dragon", true),
        taken(700, "baron", false, true),
        taken(900, "ocean_dragon", true),
        taken(1200, "ocean_dragon", false),
        taken(1500, "ocean_dragon", true, true),
        taken(1800, "elder_dragon", true),
        taken(2100, "ocean_dragon", true),
      ],
    });
    expect(timeline(view, name).map((l) => [l.at, l.tone, l.text, ...l.calls])).toEqual([
      [2100, "ours", "Took Ocean Dragon"],
      [1800, "ours", "Took Elder Dragon"],
      [1500, "ours", "Stole Ocean Dragon", "Ocean Soul"],
      [1200, "theirs", "Lost Ocean Dragon"],
      [900, "ours", "Took Ocean Dragon"],
      [700, "theirs", "Baron stolen"],
      [600, "ours", "Took Cloud Dragon"],
      [300, "ours", "Took Infernal Dragon"],
    ]);
    const unnamed = liveView({ deaths: [], built: [], feed: [1, 2, 3, 4].map((at) => taken(at, "dragon", false)) });
    expect(timeline(unnamed, name)[0]?.calls).toEqual(["Dragon Soul"]);
  });

  test("tells each enemy's power spikes on their side: a legendary built, an ultimate come or grown", () => {
    const view = liveView({
      feed: [],
      deaths: [],
      built: [],
      spikes: [
        { at: 372, champion: "MonkeyKing", item: null, level: 6 },
        { at: 660, champion: "Ahri", item: { id: 3157, name: "Zhonya's Hourglass", gold: 3250 }, level: null },
        { at: 1010, champion: "MonkeyKing", item: null, level: 11 },
      ],
    });
    const lines = timeline(view, (slug) => (slug === "MonkeyKing" ? "Wukong" : slug));
    expect(lines.map((l) => [l.at, l.tone, l.text, l.calls])).toEqual([
      [1010, "theirs", "Wukong reached level 11", ["Ultimate up"]],
      [660, "theirs", "Ahri built Zhonya's Hourglass", []],
      [372, "theirs", "Wukong reached level 6", ["Ultimate"]],
    ]);
    expect(lines[1]?.mark).toEqual({ kind: "champion", slug: "Ahri" });
    expect(new Set(lines.map((l) => l.key)).size).toBe(3);
  });

  test("names every objective, and a same-second trade comes latest first", () => {
    const objectives: [Objective, number, string][] = [
      ["inhibitor", 1, "Took an inhibitor"],
      ["voidgrub", 1, "Took a voidgrub"],
      ["herald", 1, "Took the Herald"],
      ["baron", 1, "Took Baron"],
      ["cloud_dragon", 1, "Took Cloud Dragon"],
      ["infernal_dragon", 1, "Took Infernal Dragon"],
      ["mountain_dragon", 1, "Took Mountain Dragon"],
      ["hextech_dragon", 1, "Took Hextech Dragon"],
      ["chemtech_dragon", 1, "Took Chemtech Dragon"],
      ["elder_dragon", 1, "Took Elder Dragon"],
      ["dragon", 1, "Took a dragon"],
    ];
    const view = liveView({
      feed: objectives.map(([objective, count], i) => ({
        kind: "objective",
        at: 100 + i,
        objective,
        ours: true,
        stolen: false,
        count,
      })),
      deaths: [],
      built: [],
    });
    expect(timeline(view, name).map((e) => e.text)).toEqual(objectives.map(([, , text]) => text).toReversed());

    const trade = liveView({
      feed: [{ kind: "kill", at: 300, victim: "MonkeyKing", streak: 1, ace: false }],
      deaths: [{ at: 300, killer: "MonkeyKing", killer_level: 6, level: 6, enemies: 1, unspent_gold: 0 }],
      built: [],
    });
    expect(timeline(trade, name).map((e) => e.text)).toEqual(["Killed by Wukong", "Killed Wukong"]);
  });
});

describe("against", () => {
  const track = (you: [number, number][], usual: [number, number][]): LiveTrack => ({
    you: you.map(([at, value]) => ({ at, value })),
    usual: usual.map(([at, value]) => ({ at, value })),
    standing: "behind",
  });

  test("puts the number now beside the usual now, while the benchmark reaches it", () => {
    expect(
      against(
        track(
          [
            [60, 8],
            [75, 10],
          ],
          [
            [60, 6],
            [75, 7],
          ],
        ),
      ),
    ).toEqual({ you: 10, usual: 7, standing: "behind" });
    expect(
      against(
        track(
          [
            [60, 8],
            [75, 10],
          ],
          [[60, 6]],
        ),
      ),
    ).toEqual({ you: 10, usual: null, standing: "behind" });
    expect(against(track([], []))).toBeNull();
  });
});

describe("kept, with the game's players", () => {
  const cast = [
    { id: 1, champion: "LeeSin", ours: true, me: true },
    { id: 2, champion: "Ahri", ours: true, me: false },
    { id: 3, champion: "Jinx", ours: true, me: false },
    { id: 6, champion: "Zed", ours: false, me: false },
    { id: 7, champion: "Gwen", ours: false, me: false },
  ];
  const kill = (at: number, ours: boolean, who: number[]) => ({ at, ours, mine: who.includes(1), who, spot: null });

  test("says who else was in each of the player's takedowns and who fought in each fight", () => {
    const lines = kept(
      game({
        cast,
        team_kills: [
          kill(100_000, true, [6, 1]),
          kill(300_200, true, [7, 2, 1, 3]),
          kill(600_000, true, [6, 1, 2]),
          kill(604_000, false, [2, 7]),
          kill(609_000, true, [7, 3, 1]),
        ],
        feed: [
          { kind: "kill", at: 100, victim: "Zed", streak: 1, ace: false },
          { kind: "assist", at: 300, victim: "Gwen" },
          { kind: "kill", at: 600, victim: "Zed", streak: 1, ace: false },
          { kind: "assist", at: 609, victim: "Gwen" },
          { kind: "assist", at: 900, victim: "Gwen" },
        ],
      }),
      (slug) => slug,
    );
    // Each side by name, the dead marked: the killer first, then who helped, against the one killed.
    const said = (line: (typeof lines)[number]) =>
      line.sides?.map((side) => side.map((f) => `${f.died ? "x" : ""}${f.name}`).join(" ")).join(" vs ");
    expect(lines.map((line) => [line.at, line.text, said(line)])).toEqual([
      [100, "Killed Zed", "LeeSin vs xZed"],
      [300, "Assist on Gwen", "Ahri LeeSin Jinx vs xGwen"],
      [600, "Killed Zed", "LeeSin Ahri vs xZed"],
      [609, "Assist on Gwen", "Jinx LeeSin vs xGwen"],
      [609, "Won a fight 2 for 1", "LeeSin xAhri Jinx vs xZed xGwen"],
      // A takedown the game's kills do not hold says no more than it did.
      [900, "Assist on Gwen", undefined],
    ]);
    expect(lines.find((line) => line.text.startsWith("Won a fight"))?.sides).toEqual([
      [
        { name: "LeeSin", died: false, me: true },
        { name: "Ahri", died: true, me: false },
        { name: "Jinx", died: false, me: false },
      ],
      [
        { name: "Zed", died: true, me: false },
        { name: "Gwen", died: true, me: false },
      ],
    ]);
  });

  test("says every other player's multikills once, at the last kill, and an ace on the fight it ended", () => {
    const lines = kept(
      game({
        cast,
        team_kills: [
          // The player's own double is said on their kill.
          kill(100_000, true, [6, 1]),
          kill(104_000, true, [7, 1]),
          // Gwen's triple, then a kill too late to make it a quadra.
          kill(300_000, false, [1, 7]),
          kill(309_000, false, [2, 7, 6]),
          kill(318_000, false, [3, 7]),
          kill(329_000, false, [1, 7]),
          // Four of Jinx's in a row, and the fifth inside the longer wait the game gives a pentakill.
          ...[600, 609, 618, 627, 656].map((at) => kill(at * 1000, true, [6, 3])),
          kill(700_000, true, [7, 2]),
        ],
        feed: [
          { kind: "kill", at: 100, victim: "Zed", streak: 1, ace: false },
          { kind: "kill", at: 104, victim: "Gwen", streak: 2, ace: true },
        ],
        aces: [
          { at: 104, ours: true },
          { at: 318, ours: false },
          { at: 700, ours: true },
        ],
      }),
      (slug) => slug,
    );
    const said = (line: (typeof lines)[number]) =>
      line.sides?.map((side) => side.map((f) => `${f.died ? "x" : ""}${f.name}`).join(" ")).join(" vs ");
    expect(lines.map((line) => [line.at, line.tone, line.text, ...line.calls])).toEqual([
      [100, "ours", "Killed Zed"],
      [104, "ours", "Killed Gwen", "Double kill", "Ace"],
      [318, "theirs", "Gwen got a triple kill"],
      [329, "theirs", "Lost a fight 0 for 4", "Aced"],
      [627, "ours", "Won a fight 4 for 0"],
      [656, "ours", "Jinx got a pentakill"],
      // An ace no fight ended has a line of its own.
      [700, "ours", "Ace"],
    ]);
    expect(said(lines[2] as (typeof lines)[number])).toBe("xLeeSin xAhri xJinx vs Zed Gwen");
  });

  test("says neither without the game's players", () => {
    const lines = kept(
      game({ team_kills: kills(600, [true, true, true]), feed: [{ kind: "assist", at: 600, victim: "Gwen" }] }),
      (slug) => slug,
    );
    expect(lines.every((line) => line.sides === undefined)).toBe(true);
  });

  test("says who took each objective, voidgrubs taken together as one, and who killed the player", () => {
    const recorded = game({
      cast,
      team_kills: [kill(200_400, false, [1, 6, 7])],
      taken: [
        { at: 301, ours: true, who: [3, 1] },
        { at: 400, ours: false, who: [6] },
        { at: 415, ours: false, who: [7, 6] },
        { at: 500, ours: true, who: [] },
      ],
      feed: [
        { kind: "objective", at: 300, objective: "dragon", ours: true, stolen: false, count: 1 },
        { kind: "objective", at: 415, objective: "voidgrub", ours: false, stolen: false, count: 2 },
        { kind: "objective", at: 500, objective: "tower", ours: true, stolen: false, count: 1 },
      ],
    });
    const names = (sides: ReturnType<typeof fallen>) => sides?.map((side) => side.map((f) => f.name));
    expect(kept(recorded, (slug) => slug).map((line) => names(line.sides))).toEqual([
      [["Jinx", "LeeSin"], []],
      [[], ["Zed", "Gwen"]],
      // A tower minions took names nobody.
      undefined,
    ]);
    const died = { ...recorded.deaths[0], at: 200, killer: "Zed" } as Parameters<typeof fallen>[1];
    expect(fallen(recorded, died, (slug) => slug)).toEqual([
      [{ name: "LeeSin", died: true, me: true }],
      [
        { name: "Zed", died: false, me: false },
        { name: "Gwen", died: false, me: false },
      ],
    ]);
    expect(
      fallen(game({}), died, (slug) => slug),
      "without the game's players",
    ).toBeUndefined();
  });
});
