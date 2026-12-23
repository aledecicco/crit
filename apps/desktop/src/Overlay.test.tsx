import { cleanup, fireEvent, render, screen, within } from "@solidjs/testing-library";
import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Overlay, WIDGETS, type Widget } from "./Overlay";
import { DEFAULT_PREFS } from "./settings";
import type { Death, Overlay as OverlayData } from "./types";

beforeEach(() => mockIPC(() => null, { shouldMockEvents: true }));
afterEach(async () => {
  cleanup();
  // Listeners unregister on the next tick; the mocks must outlive them.
  await new Promise((resolve) => setTimeout(resolve, 0));
  clearMocks();
});

function midGame(): OverlayData {
  return {
    version: "16.23.1",
    champion: "Ahri",
    role: "MIDDLE",
    cs: 66,
    cs_per_minute: 7.46,
    next_skill: { ability: "Q", now: true },
    // Q first, then E, then W.
    skill_order: ["Q", "W", "E", "Q", "Q", "R", "Q", "E", "Q", "E", "R", "E", "E", "W", "W", "R", "W", "W"],
    items: [
      { item: { id: 6655, name: "Luden's Companion", gold: 2750 }, owned: true },
      { item: { id: 3020, name: "Sorcerer's Shoes", gold: 1100 }, owned: false },
      { item: { id: 4645, name: "Shadowflame", gold: 3200 }, owned: false },
    ],
    next_item: { gold: 338, parts: [] },
    goal: null,
    pace: null,
    clear: null,
    gold: null,
    level: 9,
    vision: null,
    opponent: null,
    spikes: [],
    dead: null,
  };
}

const update = async (overlay: OverlayData | null) => {
  await emit("overlay", overlay);
  await new Promise((resolve) => setTimeout(resolve, 0));
};

/** The overlay's three windows on one page, in their order down the screen. */
const show = () =>
  render(() => (
    <>
      <Overlay widget="pace" />
      <Overlay widget="lane" />
      <Overlay widget="jungle" />
      <Overlay widget="build" />
      <Overlay widget="spikes" />
      <Overlay widget="death" />
    </>
  ));
const widget = (name: Widget) => screen.getByRole("region", { name: WIDGETS[name] });
const linesOf = (name: Widget) => [...widget(name).children].map((line) => line.textContent);

describe("Overlay", () => {
  test("is empty until a game runs", () => {
    show();
    expect(screen.queryByRole("region")).toBeNull();
  });

  test("is six widgets, each with its own rows: numbers, lane, jungle, build, death recap, power spikes", async () => {
    show();
    await update({
      ...midGame(),
      pace: { cs: 50, typical: { low: 52, mid: 57.6, high: 63 }, standing: "behind" },
      vision: { score: 9, usual: null },
      clear: { camp: 6, at: 203.4, best: null, goal: null, over: false },
      gold: { earned: 5420, expected: 4980, standing: "ahead" },
      opponent: { champion: "Kindred", level: 10, cs: 60 },
    });

    expect(linesOf("pace")).toEqual(["Gold 5,420 440", "CS/min 7.5", "CS 50 8 expected 58", "Vision 9"]);
    expect(linesOf("lane")).toEqual(["Level 9 1 Kindred 10", "Lane CS 66 +6 Kindred 60"]);
    expect(linesOf("jungle")).toEqual(["First clear 3:23.4"]);
    expect(linesOf("death"), "nothing while alive").toEqual([]);
    expect(linesOf("spikes"), "nothing until a spike").toEqual([]);
    expect(linesOf("build").slice(0, 4)).toEqual([
      "Level up Q",
      "Max Q › E › W",
      "Next item Sorcerer's Shoes",
      "Gold 338 to go",
    ]);
    expect(within(widget("build")).getByRole("list", { name: "Build path" })).toBeTruthy();
  });

  test("a widget with nothing to say is left empty, and so is not there, held or not", async () => {
    show();
    await update(midGame());
    expect(linesOf("lane")).toEqual([]);
  });

  test("shows CS per minute, the skill to level and the build path with the next item marked", async () => {
    show();
    await update(midGame());

    expect(screen.getByText("7.5")).toBeTruthy();
    expect(screen.getByText("Level up")).toBeTruthy();
    expect(screen.getByText("Q").closest("p")?.classList.contains("now")).toBe(true);
    const path = within(screen.getByRole("list", { name: "Build path" })).getAllByRole("listitem");
    expect(path.map((li) => li.className)).toEqual(["owned", "next", ""]);
    expect(
      within(path[1] as HTMLElement)
        .getByAltText("Sorcerer's Shoes")
        .getAttribute("src"),
    ).toBe("https://ddragon.leagueoflegends.com/cdn/16.23.1/img/item/3020.png");
  });

  test("names the skill for the next level when no point is waiting, and hides it once the order ends", async () => {
    show();
    await update({ ...midGame(), next_skill: { ability: "W", now: false } });
    expect(screen.getByText("Next level")).toBeTruthy();

    await update({ ...midGame(), next_skill: null });
    expect(screen.queryByText("Next level")).toBeNull();
    expect(screen.queryByText("Level up")).toBeNull();
  });

  test("shows the order the build maxes skills in while points are left to spend", async () => {
    show();
    await update(midGame());
    expect(document.querySelector(".max")?.textContent).toBe("Max Q › E › W");

    await update({ ...midGame(), next_skill: null });
    expect(document.querySelector(".max")).toBeNull();
  });

  test("counts the gold still missing for the next item", async () => {
    show();
    await update(midGame());
    expect(document.querySelector(".next-item")?.textContent).toBe("Next item Sorcerer's Shoes");
    expect(document.querySelector(".next-item img")?.getAttribute("src")).toContain("3020");
    expect(document.querySelector(".gold")?.textContent).toBe("Gold 338 to go");

    await update({ ...midGame(), next_item: { gold: 2338, parts: [] } });
    expect(document.querySelector(".gold")?.textContent).toBe("Gold 2,338 to go");
    expect(screen.queryByRole("list", { name: "Its parts" })).toBeNull();

    await update({ ...midGame(), next_item: { gold: 0, parts: [] } });
    expect(document.querySelector(".gold")?.textContent).toBe("Gold In hand");
    expect(document.querySelector(".gold")?.classList.contains("ready")).toBe(true);

    await update({ ...midGame(), next_item: null });
    expect(document.querySelector(".gold")).toBeNull();
  });

  test("lists the next item's parts in order, those in reach outlined and those held faint", async () => {
    show();
    const part = (id: number, name: string, price: number | null, affordable: boolean) => ({
      item: { id, name, gold: 0 },
      price,
      affordable,
    });
    await update({
      ...midGame(),
      next_item: {
        gold: 1050,
        parts: [
          part(3044, "Phage", 750, true),
          part(1037, "Pickaxe", 875, false),
          part(3067, "Kindlegem", null, false),
        ],
      },
    });
    const parts = within(screen.getByRole("list", { name: "Its parts" })).getAllByRole("listitem");
    expect(parts.map((li) => [li.querySelector("img")?.alt, li.textContent, li.className])).toEqual([
      ["Phage", "750", "affordable"],
      ["Pickaxe", "875", ""],
      ["Kindlegem", "", "held"],
    ]);
  });

  test("tracks the focus goal with its pace, and shows nothing without one", async () => {
    show();
    await update(midGame());
    expect(document.querySelector(".goal")).toBeNull();

    await update({
      ...midGame(),
      goal: { goal: { kind: "cs_at_ten", target: 70 }, value: 38, pace: 75.6, state: "on_track" },
    });
    const goal = document.querySelector(".goal");
    expect(goal?.textContent).toBe("On track 76 / 70 CS by 10:00");
    expect(goal?.className).toBe("goal on_track");

    await update({ ...midGame(), goal: { goal: { kind: "deaths", max: 3 }, value: 4, pace: null, state: "missed" } });
    expect(document.querySelector(".goal")?.textContent).toBe("Missed 4 / 3 deaths");
  });

  test("puts CS against the expected, the gap coloured with an arrow only outside the usual", async () => {
    show();
    await update(midGame());
    expect(document.querySelector(".pace")?.textContent, "the row holds its place without a usual").toBe("CS 66");

    const typical = { low: 61.6, mid: 70.2, high: 78.4 };
    const pace = () => document.querySelector(".pace");
    const gap = () => pace()?.querySelector(".gap");
    await update({ ...midGame(), pace: { cs: 81, typical, standing: "ahead" } });
    expect(pace()?.textContent).toBe("CS 81 11 expected 70");
    expect(gap()?.className).toBe("gap ahead");
    expect(within(gap() as HTMLElement).getByRole("img", { name: "ahead" })).toBeTruthy();

    await update({ ...midGame(), pace: { cs: 50, typical, standing: "behind" } });
    expect(pace()?.textContent).toBe("CS 50 20 expected 70");
    expect(gap()?.className).toBe("gap behind");

    await update({ ...midGame(), pace: { cs: 66, typical, standing: "even" } });
    expect(pace()?.textContent).toBe("CS 66 −4 expected 70");
    expect(gap()?.className).toBe("gap even");
    expect(gap()?.querySelector("svg")).toBeNull();

    await update({ ...midGame(), pace: { cs: 70, typical, standing: "even" } });
    expect(gap()?.textContent, "no word and no number: a mark").toBe("");
    expect(within(gap() as HTMLElement).getByLabelText("even")).toBeTruthy();
  });

  test("names the first clear from its first second, then times each camp against the fastest", async () => {
    show();
    await update({ ...midGame(), clear: { camp: 0, at: 0, best: null, goal: 203.4, over: false } });
    expect(document.querySelector(".clear")?.textContent).toBe("First clear 0/6 best 3:23.4");
    await update({ ...midGame(), clear: { camp: 0, at: 0, best: null, goal: null, over: false } });
    expect(document.querySelector(".clear")?.textContent).toBe("First clear 0/6");

    await update({ ...midGame(), clear: { camp: 3, at: 141.06, best: 142.3, goal: null, over: false } });
    const clear = () => document.querySelector(".clear");
    expect(clear()?.textContent).toBe("First clear 2:21.1 1.2 s 3/6");
    expect(clear()?.querySelector(".gap")?.className).toBe("gap ahead");

    await update({ ...midGame(), clear: { camp: 4, at: 170.5, best: 168, goal: null, over: false } });
    expect(clear()?.textContent).toBe("First clear 2:50.5 2.5 s 4/6");
    expect(clear()?.querySelector(".gap")?.className).toBe("gap behind");

    await update({ ...midGame(), clear: { camp: 1, at: 103.3, best: null, goal: null, over: false } });
    expect(clear()?.textContent).toBe("First clear 1:43.3 1/6");

    await update({ ...midGame(), clear: { camp: 6, at: 203.4, best: 203.4, goal: null, over: false } });
    expect(clear()?.textContent).toBe("First clear 3:23.4 ");
    expect(within(clear() as HTMLElement).getByLabelText("even")).toBeTruthy();

    await update({ ...midGame(), clear: null });
    expect(clear()).toBeNull();
  });

  test("leads the numbers with gold earned, against the usual while there is one and coloured once lanes settle", async () => {
    show();
    const gold = () => document.querySelector(".earned");
    await update(midGame());
    expect(gold(), "no row until the game's gold is followed").toBeNull();

    await update({ ...midGame(), gold: { earned: 512, expected: null, standing: null } });
    expect(gold()?.textContent, "the first minute has no usual").toBe("Gold 512");

    await update({ ...midGame(), gold: { earned: 1180, expected: 1240, standing: null } });
    expect(gold()?.textContent).toBe("Gold 1,180 \u221260");
    expect(gold()?.querySelector(".gap")?.className, "no side before lanes settle").toBe("gap even");

    await update({ ...midGame(), gold: { earned: 5420, expected: 6800, standing: "behind" } });
    expect(gold()?.textContent).toBe("Gold 5,420 1,380");
    expect(within(gold() as HTMLElement).getByLabelText("behind")).toBeTruthy();

    await update({ ...midGame(), gold: { earned: 5420, expected: 5420, standing: "even" } });
    expect(gold()?.textContent).toBe("Gold 5,420 ");
    expect(within(gold() as HTMLElement).getByLabelText("even")).toBeTruthy();
  });

  test("stays faint and still until Tab holds it forward, then drags with the mouse", async () => {
    mockWindows("overlay-build");
    const calls: string[] = [];
    mockIPC(
      (cmd) => {
        calls.push(cmd);
        return null;
      },
      { shouldMockEvents: true },
    );
    show();
    await update(midGame());
    const overlay = widget("build");
    const held = async (down: boolean) => {
      await emit("overlay-held", down);
      await new Promise((resolve) => setTimeout(resolve, 0));
    };

    expect(overlay.classList.contains("held")).toBe(false);
    fireEvent.mouseDown(overlay);

    await held(true);
    expect(overlay.classList.contains("held")).toBe(true);
    fireEvent.mouseDown(overlay, { button: 2 });
    expect(calls).not.toContain("plugin:window|start_dragging");
    fireEvent.mouseDown(overlay);
    expect(calls.filter((c) => c === "plugin:window|start_dragging")).toHaveLength(1);

    await held(false);
    expect(overlay.classList.contains("held")).toBe(false);
    fireEvent.mouseDown(overlay);
    expect(calls.filter((c) => c === "plugin:window|start_dragging")).toHaveLength(1);
  });

  test("puts the vision score against the player's own usual once there is one", async () => {
    show();
    const vision = () => document.querySelector(".vision");
    await update(midGame());
    expect(vision()).toBeNull();

    await update({ ...midGame(), vision: { score: 9, usual: null } });
    expect(vision()?.textContent).toBe("Vision 9");

    const typical = { low: 8, mid: 11.4, high: 14 };
    await update({ ...midGame(), vision: { score: 6, usual: { typical, standing: "behind" } } });
    expect(vision()?.textContent).toBe("Vision 6 5 usual 11");
    expect(vision()?.querySelector(".gap")?.className).toBe("gap behind");

    await update({ ...midGame(), vision: { score: 15, usual: { typical, standing: "ahead" } } });
    expect(vision()?.querySelector(".gap")?.className).toBe("gap ahead");
  });

  test("keeps the lane opponent's level and CS beside the player's all game", async () => {
    show();
    const rival = () => document.querySelector(".rival");
    const farm = () => document.querySelector(".rival-cs");
    await update({ ...midGame(), opponent: { champion: "Kindred", level: 9, cs: 60 } });
    expect(rival()?.textContent).toBe("Level 9  Kindred 9");
    expect(within(rival() as HTMLElement).getByLabelText("even")).toBeTruthy();
    expect(farm()?.textContent, "the game counts theirs in tens").toBe("Lane CS 66 +6 Kindred 60");
    expect(farm()?.querySelector(".gap")?.className).toBe("gap even");

    // The game tells only part of an enemy jungler's CS, so a jungler's lane widget is the level row alone.
    await update({ ...midGame(), cs: 110, opponent: { champion: "Kindred", level: 9, cs: null } });
    expect(rival()?.textContent).toBe("Level 9  Kindred 9");
    expect(farm()).toBeNull();

    await update({ ...midGame(), cs: 41, opponent: { champion: "Kindred", level: 8, cs: 60 } });
    expect(rival()?.querySelector(".gap")?.className).toBe("gap ahead");
    expect(farm()?.textContent).toBe("Lane CS 41 19 Kindred 60");
    expect(farm()?.querySelector(".gap")?.className).toBe("gap behind");

    await update({ ...midGame(), opponent: { champion: "Kindred", level: 10, cs: 60 } });
    expect(rival()?.textContent).toBe("Level 9 1 Kindred 10");
    expect(rival()?.querySelector(".gap")?.className).toBe("gap behind");
    expect(document.querySelector(".finished")).toBeNull();
  });

  test("warns of every enemy's power spikes in their own widget, each named and labelled", async () => {
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    show();
    const opponent = { champion: "Diana", level: 6, cs: 60 };
    await update({
      ...midGame(),
      opponent,
      spikes: [
        { kind: "item", champion: "Diana", item: { id: 3115, name: "Nashor's Tooth", gold: 2900 }, early: null },
        { kind: "ultimate", champion: "Diana", level: 6, early: null, ahead: false },
      ],
    });
    expect(linesOf("spikes")).toEqual([
      "Spike Diana",
      "Finished Nashor's Tooth",
      "Spike Diana",
      "Reached Level 6 ultimate",
    ]);
    expect(widget("spikes").querySelector("img")?.getAttribute("src")).toBe(
      "https://ddragon.leagueoflegends.com/cdn/16.23.1/img/item/3115.png",
    );
    expect(linesOf("lane"), "the lane keeps its two rows").toHaveLength(2);

    // An item ahead of when their champion usually has it, and an ultimate before the player's own.
    await update({
      ...midGame(),
      opponent,
      spikes: [
        { kind: "item", champion: "Diana", item: { id: 3115, name: "Nashor's Tooth", gold: 2900 }, early: 95.4 },
        { kind: "ultimate", champion: "Diana", level: 6, early: null, ahead: true },
      ],
    });
    expect(linesOf("spikes")).toEqual([
      "Spike Diana1:35 early",
      "Finished Nashor's Tooth",
      "Spike DianaBefore you",
      "Reached Level 6 ultimate",
    ]);
    // An ultimate ahead of when their champion usually has it says by how long.
    await update({
      ...midGame(),
      opponent,
      spikes: [{ kind: "ultimate", champion: "Diana", level: 6, early: 40, ahead: true }],
    });
    expect(linesOf("spikes").slice(-2)).toEqual(["Spike Diana0:40 early", "Reached Level 6 ultimate"]);

    // Two enemies at the same level, once the first spikes have had their turn: each has its own rows.
    now += 10_000;
    await update({
      ...midGame(),
      opponent,
      spikes: [
        { kind: "ultimate", champion: "Diana", level: 11, early: null, ahead: false },
        { kind: "ultimate", champion: "Lee Sin", level: 11, early: null, ahead: false },
      ],
    });
    expect(linesOf("spikes")).toEqual([
      "Spike Diana",
      "Reached Level 11 ultimate up",
      "Spike Lee Sin",
      "Reached Level 11 ultimate up",
    ]);

    // More than its window has room for: the two showing keep their place, the rest wait their turn.
    now += 3000;
    await update({
      ...midGame(),
      opponent,
      spikes: [
        { kind: "item", champion: "Diana", item: { id: 3115, name: "Nashor's Tooth", gold: 2900 }, early: null },
        { kind: "ultimate", champion: "Diana", level: 11, early: null, ahead: false },
        { kind: "ultimate", champion: "Lee Sin", level: 11, early: null, ahead: false },
        { kind: "ultimate", champion: "Jinx", level: 11, early: null, ahead: false },
      ],
    });
    expect(linesOf("spikes")).toEqual([
      "Spike Diana",
      "Reached Level 11 ultimate up",
      "Spike Lee Sin",
      "Reached Level 11 ultimate up",
    ]);
    now += 3000;
    await update({
      ...midGame(),
      opponent,
      spikes: [{ kind: "ultimate", champion: "Diana", level: 11, early: null, ahead: false }],
    });
    expect(linesOf("spikes"), "the ones waiting are shown though they stand no more").toEqual([
      "Spike Diana",
      "Finished Nashor's Tooth",
      "Spike Jinx",
      "Reached Level 11 ultimate up",
    ]);
  });

  const killed = (death: Partial<Death>, killer: string | null = "Kindred"): OverlayData["dead"] => ({
    respawn: 23.7,
    death: { at: 754, killer: "Kindred", killer_level: 8, level: 6, enemies: 2, unspent_gold: 1450, ...death },
    killer,
  });
  const lines = () => [...document.querySelectorAll(".overlay > p")].map((p) => p.textContent);

  test("while dead, a recap of the death shows in its own widget and the others stay", async () => {
    show();
    await update({
      ...midGame(),
      level: 6,
      goal: { goal: { kind: "deaths", max: 4 }, value: 3, pace: null, state: "on_track" },
      pace: { cs: 50, typical: { low: 52, mid: 57.6, high: 63 }, standing: "behind" },
      vision: { score: 9, usual: null },
      clear: { camp: 6, at: 203.4, best: null, goal: null, over: false },
      opponent: { champion: "Kindred", level: 8, cs: 60 },
      dead: killed({}),
    });

    expect(linesOf("death")).toEqual(["Respawn 0:24", "Killed by Kindred", "Why Caught by 2", "On track 3 / 4 deaths"]);
    expect(linesOf("pace")).toEqual(["CS/min 7.5", "On track 3 / 4 deaths", "CS 50 8 expected 58", "Vision 9"]);
    expect(linesOf("lane")).toEqual(["Level 6 2 Kindred 8", "Lane CS 66 +6 Kindred 60"]);
    expect(linesOf("jungle")).toEqual(["First clear 3:23.4"]);
  });

  test("the player's settings turn the recap off and set how faint the overlay stays", async () => {
    show();
    await update({ ...midGame(), dead: killed({}) });
    expect(linesOf("death")[0]).toBe("Respawn 0:24");
    const pace = () => screen.getByRole("region", { name: WIDGETS.pace });
    expect(pace().style.getPropertyValue("--rest"), "normal until the player sets it").toBe("0.55");

    await emit("settings", { ...DEFAULT_PREFS, death_recap: false, overlay_rest: "faint" });
    await update({ ...midGame(), dead: killed({}) });
    expect(linesOf("death"), "no recap").toEqual([]);
    expect(pace().style.getPropertyValue("--rest")).toBe("0.35");
  });

  test("the recap says only what the death shows, and keeps a focus goal only about deaths", async () => {
    show();
    const recap = () => linesOf("death");
    const cs = { goal: { kind: "cs_at_ten", target: 70 }, value: 50, pace: 68, state: "behind" } as const;

    await update({ ...midGame(), goal: cs, dead: { respawn: 0.38, death: null, killer: null } });
    expect(recap()).toEqual(["Respawn 0:01"]);

    // A duel at even levels with the gold spent.
    await update({ ...midGame(), dead: killed({ enemies: 1, killer_level: 7, unspent_gold: 200 }) });
    expect(recap()).toEqual(["Respawn 0:24", "Killed by Kindred", "Why Lost the duel a level down"]);

    await update({
      ...midGame(),
      dead: killed({ killer: null, killer_level: null, enemies: 0, unspent_gold: 0 }, null),
    });
    expect(recap()).toEqual(["Respawn 0:24", "Killed by Turret or monster", "Why Turret or monster"]);

    await update({ ...midGame(), dead: null });
    expect(recap()).toEqual([]);
  });

  test("clears when the game ends", async () => {
    show();
    await update(midGame());
    await update(null);
    expect(screen.queryByRole("region")).toBeNull();
  });
});
