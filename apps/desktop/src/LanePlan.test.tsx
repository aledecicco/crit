import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, test, vi } from "vitest";
import { LanePlan } from "./LanePlan";
import { catalog } from "./testing/fixtures";
import { game } from "./testing/games";
import type { LivePlayer } from "./types";

afterEach(() => {
  cleanup();
  clearMocks();
});

const players: LivePlayer[] = [
  { riot_id: null, champion: "Ahri", position: "MIDDLE", ally: true, is_me: true, skin: null },
  { riot_id: null, champion: "MonkeyKing", position: "MIDDLE", ally: false, is_me: false, skin: 5 },
];

const times = (first: number) => [
  { low: first - 60, mid: first, high: first + 60 },
  { low: first + 300, mid: first + 360, high: first + 420 },
];

describe("LanePlan", () => {
  test("sets both champions face to face: who wins the lane, what each usually has, and the player's own record", async () => {
    mockIPC((cmd, args) => {
      const slug = (args as { slug?: string }).slug;
      if (cmd === "benchmark")
        return {
          champion: 0,
          role: "MIDDLE",
          patch: "16.23",
          rank: "ALL",
          games: 900,
          // Ahri has 80 CS and 4,000 gold at 10:00 here; Wukong 70 and 4,100.
          cs: Array.from({ length: 10 }, () => ({ low: 0, mid: slug === "Ahri" ? 80 : 70, high: 0 })),
          gold: Array.from({ length: 10 }, () => ({ low: 0, mid: slug === "Ahri" ? 4000 : 4100, high: 0 })),
          core_item_times: times(slug === "Ahri" ? 560 : 620),
        };
      if (cmd === "matchups")
        return [
          {
            champion: 103,
            role: "MIDDLE",
            patch: "16.23",
            rank: "ALL",
            opponents: [{ opponent: 62, games: 400, wins: 220 }],
          },
        ];
      if (cmd === "games") return [game({ opponent: "MonkeyKing", won: false, note: "He all-ins at 6." })];
      throw new Error(`unexpected ${cmd}`);
    });
    const onOpen = vi.fn();
    render(() => <LanePlan players={players} catalog={catalog} rank="ALL" onOpen={onOpen} at={600} />);
    const rate = await screen.findByRole("img", { name: "Lane win rate 55.0%" });
    expect(rate.textContent, "each side's share, at its end of the bar").toBe("55.0%45.0%Wins the lane");
    const opponent = screen.getByRole("button", { name: "Wukong" });
    expect(opponent.querySelector("img")?.getAttribute("src")).toBe(
      "https://ddragon.leagueoflegends.com/cdn/img/champion/tiles/MonkeyKing_5.jpg",
    );
    opponent.click();
    expect(onOpen).toHaveBeenCalledWith("MonkeyKing");
    const table = screen.getByRole("table", { name: "What each usually has" });
    expect(
      within(table)
        .getAllByRole("row")
        .map((r) => r.textContent),
    ).toEqual([
      "UsuallyAhriWukong",
      "CS at 10:008070",
      "Gold at 10:004,0004,100",
      "First item9:2010:20",
      "Second item15:2016:20",
    ]);
    // The better of the two is in bold where they stand apart: Ahri's CS and items, neither's gold.
    expect([...table.querySelectorAll("td.more")].map((td) => td.textContent)).toEqual(["80", "9:20", "15:20"]);
    // Ten minutes in, Ahri's first item time has passed.
    expect([...table.querySelectorAll("td.past")].map((td) => td.textContent)).toEqual(["9:20"]);
    expect(await screen.findByText("He all-ins at 6.")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Your notes against Wukong" }).textContent).toMatch(
      /^You vs Wukong0W 1L/,
    );
  });

  test("marks a side's missing times and drops the table when neither side has any", async () => {
    let opponentTimes = true;
    mockIPC((cmd, args) => {
      const slug = (args as { slug?: string }).slug;
      if (cmd === "benchmark") {
        if (slug === "Ahri") throw "no benchmark";
        return opponentTimes
          ? {
              champion: 0,
              role: "MIDDLE",
              patch: "16.23",
              rank: "ALL",
              games: 900,
              cs: [],
              gold: [],
              core_item_times: times(620),
            }
          : null;
      }
      if (cmd === "matchups") return [];
      if (cmd === "games") return [];
      throw new Error(`unexpected ${cmd}`);
    });
    render(() => <LanePlan players={players} catalog={catalog} rank="ALL" onOpen={() => {}} />);
    const table = await screen.findByRole("table", { name: "What each usually has" });
    expect(
      within(table)
        .getAllByRole("row")
        .map((r) => r.textContent),
    ).toEqual(["UsuallyAhriWukong", "First item–10:20", "Second item–16:20"]);
    expect(screen.queryByRole("img", { name: /Lane win rate/ })).toBeNull();
    cleanup();

    opponentTimes = false;
    render(() => <LanePlan players={players} catalog={catalog} rank="ALL" onOpen={() => {}} />);
    expect(await screen.findByRole("region", { name: "Lane plan" })).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByRole("table")).toBeNull();
  });

  test("in a running game, opens on both players' numbers now and what the opponent holds", async () => {
    mockIPC((cmd) => {
      if (cmd === "benchmark") return null;
      if (cmd === "matchups" || cmd === "games") return [];
      throw new Error(`unexpected ${cmd}`);
    });
    const score = { level: 9, kills: 4, deaths: 1, assists: 2, cs: 90, vision: 10, gold: 5000 };
    const them = {
      champion: "MonkeyKing",
      level: 8,
      kills: 1,
      deaths: 4,
      assists: 0,
      cs: 90,
      items: [{ id: 3071, name: "Black Cleaver", gold: 3000 }],
    };
    render(() => (
      <LanePlan players={players} catalog={catalog} rank="ALL" onOpen={() => {}} now={{ me: score, them }} />
    ));
    const table = await screen.findByRole("table", { name: "Both of you now" });
    expect(
      within(table)
        .getAllByRole("row")
        .map((r) => r.textContent),
    ).toEqual(["NowYouWukong", "Level98", "CS9090", "K / D / A4 / 1 / 21 / 4 / 0"]);
    expect([...table.querySelectorAll("td.more")].map((td) => td.textContent)).toEqual(["9", "4 / 1 / 2"]);
    const held = screen.getByText("Wukong has").parentElement;
    expect(held?.querySelectorAll("img")).toHaveLength(1);
  });

  test("stays out of the way without a lane opponent", () => {
    mockIPC(() => null);
    const { container } = render(() => (
      <LanePlan players={players.slice(0, 1)} catalog={catalog} rank="ALL" onOpen={() => {}} />
    ));
    expect(container.textContent).toBe("");
  });
});
