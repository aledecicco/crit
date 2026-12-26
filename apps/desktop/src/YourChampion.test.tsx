import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { catalog } from "./testing/fixtures";
import { game, scoreLine } from "./testing/games";
import type { GameRecord, MatchView, ProfileView, Role } from "./types";
import { YourChampion } from "./YourChampion";

afterEach(() => {
  cleanup();
  clearMocks();
});

const ahri = { id: 103, slug: "Ahri", name: "Ahri" };
const NOW = 1_700_000_000_000;

const match = (i: number, overrides: Partial<MatchView> = {}): MatchView => ({
  id: `EUW1_${i}`,
  queue_id: 420,
  started_at: NOW - (i + 1) * 3_600_000,
  duration_seconds: 1800,
  champion: 103,
  role: "MIDDLE",
  win: i % 2 === 0,
  remake: false,
  kills: 6,
  deaths: 3,
  assists: 9,
  creep_score: 210,
  items: [],
  trinket: null,
  summoner_spells: [],
  ...overrides,
});

function serve(matches: MatchView[] | string = []) {
  const asked: unknown[] = [];
  mockIPC((cmd, args) => {
    asked.push({ cmd, ...(args as object) });
    if (cmd === "benchmark") {
      return { cs: Array.from({ length: 20 }, (_, i) => ({ low: i * 6, mid: (i + 1) * 7, high: (i + 1) * 7.5 })) };
    }
    if (cmd !== "profile") throw new Error(`unexpected ${cmd}`);
    if (typeof matches === "string") throw matches;
    return {
      mocked: false,
      riot_id: { game_name: "Caps", tag_line: "EUW" },
      region: "EUW1",
      level: 1,
      profile_icon: 1,
      ranked: [],
      matches,
    } satisfies ProfileView;
  });
  return asked;
}

const show = (games: GameRecord[], onOpen = vi.fn(), onOpenGame = vi.fn()) =>
  render(() => (
    <YourChampion
      champion={ahri}
      catalog={catalog}
      rank="ALL"
      games={games}
      region="EUW1"
      now={() => NOW}
      onOpen={onOpen}
      onOpenGame={onOpenGame}
    />
  ));

const thirds = (list: HTMLElement) =>
  within(list)
    .getAllByRole("listitem")
    .map((li) => [...li.children].map((block) => block.textContent));

/** Twelve games on Ahri mid, one a day and newest first: seven won, the score known, one lane opponent met in all. */
const mine = () =>
  Array.from({ length: 12 }, (_, i) =>
    game({
      ended_at: NOW - (i + 1) * 86_400_000,
      won: i < 7,
      seconds: 1800,
      cs: Array.from({ length: 30 }, (_, m) => (m + 1) * 8),
      opponent: "MonkeyKing",
      teams: [
        {
          won: i < 7,
          players: [
            scoreLine({ me: true, kills: 6, deaths: 3, assists: 9, cs: 240, gold: 12_000, damage: 21_000, vision: 18 }),
          ],
        },
        { won: i >= 7, players: [scoreLine({})] },
      ],
    }),
  );

describe("YourChampion", () => {
  test("adds up the player's games on the champion and lists the latest", async () => {
    const asked = serve();
    const onOpen = vi.fn();
    const onOpenGame = vi.fn();
    const others = Array.from({ length: 10 }, (_, i) => game({ champion: "Zed", won: i < 3 }));
    show([...mine(), ...others], onOpen, onOpenGame);

    expect(screen.getByRole("heading", { name: "Your Ahri" })).toBeTruthy();
    expect(await screen.findByText("Usual")).toBeTruthy();
    expect(thirds(screen.getByRole("list", { name: "Numbers" }))).toEqual([
      ["Record", "7 Won 5 Lost", "58.3%"],
      ["K / D / A", "6.0 / 3.0 / 9.0", "5.0 KDA"],
      ["CS a minute", "8.0", "Usual 7.0"],
      ["Gold a minute", "400"],
      ["Damage a minute", "700"],
      ["Vision", "18.0 a game"],
    ]);
    expect(screen.getByRole("img", { name: "Ahead" })).toBeTruthy();
    expect(asked).toContainEqual({ cmd: "benchmark", slug: "Ahri", role: "MIDDLE", rank: "ALL" });
    expect(document.querySelectorAll(".pace-lines")).toHaveLength(1);
    expect(screen.getByText("Win rate by day").parentElement?.textContent).toBe("Win rate by day58.3%");
    expect(screen.getByText("58.3% of games won on Ahri, against 30.0% on every other champion.")).toBeTruthy();

    const opponents = screen.getByRole("region", { name: "Lane opponents" });
    expect(within(opponents).getByRole("listitem").textContent).toBe("Wukong7 Won 5 Lost58.3%");
    within(opponents).getByRole("button", { name: "Wukong" }).click();
    expect(onOpen).toHaveBeenCalledWith("MonkeyKing");
    const latest = within(screen.getByRole("region", { name: "Latest games" })).getAllByRole("listitem");
    expect(latest).toHaveLength(6);
    expect(latest[0]?.textContent).toBe("W6 / 3 / 9240 CSvs Wukong30:00 · 1 d ago");
    within(latest[0] as HTMLElement)
      .getByRole("button")
      .click();
    expect(onOpenGame).toHaveBeenCalledWith(NOW - 86_400_000);
  });

  test("shows a jungler's first clears, and what there is of a game with little kept", async () => {
    serve();
    const clears = [201.4, 205, 199.8].map((last, i) =>
      game({
        role: "JUNGLE",
        ended_at: NOW - i * 60_000,
        won: null,
        cs: [],
        first_clear: [70, 96, 120, 147, 174, last],
      }),
    );
    show(clears);
    expect((await screen.findByText("Latest clear")).closest("figcaption")?.textContent).toBe(
      "Latest clear3:21.4Fastest3:19.8Usual 3:21.4",
    );
    expect(screen.queryByRole("list", { name: "Numbers" })?.children).toHaveLength(0);
    const latest = within(screen.getByRole("region", { name: "Latest games" })).getAllByRole("listitem");
    expect(latest[0]?.textContent).toBe("–3:21.4 Clearvs Wukong30:34 · 0 min ago");
    expect(within(latest[0] as HTMLElement).getByRole("img", { name: "No result" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Lane opponents" })).toBeNull();
  });

  test("keeps a jungler's clears to the jungle on a champion shown in another role", async () => {
    serve();
    const shown: Role = "MIDDLE";
    const clears = [201.4, 205].map((last, i) =>
      game({ role: "JUNGLE", ended_at: NOW - i * 60_000, first_clear: [70, 96, 120, 147, 174, last] }),
    );
    render(() => (
      <YourChampion champion={ahri} catalog={catalog} rank="ALL" games={clears} region="EUW1" role={shown} />
    ));
    expect((await screen.findByRole("region", { name: "Latest games" })).textContent).not.toContain("Clear");
    expect(screen.queryByText("Latest clear")).toBeNull();
  });

  test("says so before the player has a game on the champion", () => {
    serve();
    show([game({ champion: "Zed" })]);
    expect(screen.getByText("No games on Ahri yet")).toBeTruthy();
  });

  test("looks at another player's games on the champion, and comes back to the player's own", async () => {
    const asked = serve([...Array.from({ length: 6 }, (_, i) => match(i)), match(9, { champion: 64 })]);
    const user = userEvent.setup();
    show(mine());
    await screen.findByText("Usual");

    await user.type(screen.getByRole("searchbox", { name: "Riot ID" }), "Caps{Enter}");
    expect(await screen.findByRole("heading", { name: "Caps’s Ahri" })).toBeTruthy();
    expect(asked).toContainEqual({ cmd: "profile", region: "EUW1", riotId: "Caps#EUW" });
    const numbers = await screen.findByRole("list", { name: "Numbers" });
    expect(thirds(numbers).slice(0, 2)).toEqual([
      ["Record", "3 Won 3 Lost", "50.0%"],
      ["K / D / A", "6.0 / 3.0 / 9.0", "5.0 KDA"],
    ]);
    expect(within(screen.getByRole("region", { name: "Latest games" })).getAllByRole("listitem")[0]?.textContent).toBe(
      "W6 / 3 / 9210 CS30:00 · 30 min ago",
    );
    const whose = within(screen.getByRole("group", { name: "Whose games" }));
    expect(whose.getByRole("button", { name: "Caps" }).getAttribute("aria-pressed")).toBe("true");

    await user.click(whose.getByRole("button", { name: "You" }));
    expect(screen.getByRole("heading", { name: "Your Ahri" })).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Whose games" })).toBeNull();
  });

  test("says when the other player has no games on it, or cannot be found", async () => {
    serve([match(0, { champion: 64 })]);
    const user = userEvent.setup();
    const { unmount } = show([]);
    await user.type(screen.getByRole("searchbox", { name: "Riot ID" }), "Caps{Enter}");
    expect(await screen.findByText("No recent games on Ahri")).toBeTruthy();
    unmount();

    serve("not found");
    vi.spyOn(console, "error").mockImplementation(() => {});
    show([]);
    await user.type(screen.getByRole("searchbox", { name: "Riot ID" }), "Nobody{Enter}");
    expect(await screen.findByText("Could not find this player.")).toBeTruthy();
  });
});
