import { describe, expect, test } from "vitest";
import { FIGHT_GAP } from "./fights";
import { against, timeline } from "./liveMoments";
import { liveView } from "./testing/fixtures";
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
