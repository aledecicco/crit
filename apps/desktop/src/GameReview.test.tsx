import { cleanup, fireEvent, render, screen, waitFor, within } from "@solidjs/testing-library";
import type { Channel } from "@tauri-apps/api/core";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { type Rarity, rarities } from "./badges";
import { championName } from "./catalog";
import { openConstruction } from "./construction";
import { GameHighlights, GameReview } from "./GameReview";
import { catalog } from "./testing/fixtures";
import { death, game } from "./testing/games";
import { kills } from "./testing/timelines";
import type { Badge, GameRecord, ReplayOpened, ReplayStep } from "./types";

afterEach(async () => {
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 0));
  clearMocks();
});

let submitted: unknown = null;

/** One click on a replay as the app runs it: the steps it sends, then how it ends, once `until` settles. */
type Run = { steps?: ReplayStep[]; until?: Promise<void>; ends?: ReplayOpened | Error };

async function run(r: Run, args: unknown) {
  for (const step of r.steps ?? []) (args as { onStep: Channel<ReplayStep> }).onStep.onmessage(step);
  await r.until;
  if (r.ends instanceof Error) throw r.ends.message;
  return r.ends ?? "watching";
}

function gate() {
  let open = () => {};
  const until = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { until, open };
}

function serve(watch: Run = {}, clips: Run = {}) {
  const calls = { goals: [] as unknown[], watched: [] as unknown[], notes: [] as unknown[] };
  mockIPC(
    (cmd, args) => {
      if (cmd === "set_note") return void calls.notes.push(args);
      if (cmd === "benchmark") return null;
      if (cmd === "set_goal") {
        calls.goals.push((args as { goal: unknown }).goal);
        return { goal: null, results: [], streak: 0 };
      }
      if (cmd === "submit_game") return submitted;
      if (cmd === "make_clips") return run(clips, args);
      if (cmd === "watch_moment") {
        const { gameId, at } = args as { gameId: number; at: number };
        calls.watched.push({ gameId, at });
        return run(watch, args);
      }
      throw new Error(`unexpected ${cmd}`);
    },
    { shouldMockEvents: true },
  );
  return calls;
}

const name = (slug: string) => championName(catalog, slug);

const review = (
  g: GameRecord,
  props: { online?: boolean; badges?: Badge[]; rarity?: Map<string, Rarity>; onChange?: () => void } = {},
) => render(() => <GameReview game={g} name={name} onChange={props.onChange ?? (() => {})} {...props} />);

// The boards and the clips are under construction: these tests open them to check what is behind.
beforeEach(() => openConstruction());
afterEach(() => openConstruction(false));

describe("GameReview", () => {
  test("under construction, leaves the clips and the boards out", async () => {
    openConstruction(false);
    render(() => <GameReview game={game({ game_id: 7 })} name={(slug) => slug} onChange={() => {}} online />);
    await screen.findByRole("region", { name: "Game review" });
    expect(screen.queryByText("Under construction")).toBeNull();
    expect(screen.queryByRole("button", { name: "Make highlight clips" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Put this game on the boards" })).toBeNull();
  });

  test("explains each death and opens the replay just before it", async () => {
    const { watched } = serve();
    review(
      game({
        deaths: [death({ at: 405, enemies: 3 }), death({ at: 900, enemies: 2, unspent_gold: 2100 })],
        // The first death opened a fight the team went on to lose.
        team_kills: kills(405, [false, false, true, false]),
      }),
    );

    const shown = await screen.findByRole("region", { name: "Game review" });
    expect(shown.querySelector("h3")?.textContent).toBe("Ahri vs Wukong Win · 30:34");
    const deaths = within(shown)
      .getAllByRole("listitem")
      .filter((li) => li.parentElement?.className === "deaths" && li.classList.contains("death"));
    // A death is headed like every other line: what happened, then why as a call.
    expect(deaths.map((d) => [d.querySelector(".what")?.textContent, d.querySelector(".call")?.textContent])).toEqual([
      ["Killed by Wukong", "Caught by 3"],
      ["Killed by Wukong", "Caught by 2"],
    ]);
    expect(deaths.map((d) => d.querySelector(".time")?.textContent)).toEqual(["6:45", "15:00"]);
    expect(deaths[1]?.textContent).toContain("2,100 gold unspent");
    expect(deaths.map((d) => d.querySelector(".causes .fight")?.textContent ?? null)).toEqual([
      "Your team then lost a fight, 1 for 3",
      null,
    ]);

    fireEvent.click(within(deaths[0] as HTMLElement).getByRole("button", { name: "Watch from 6:30" }));
    expect(await screen.findByText("Playing from 6:30")).toBeTruthy();
    expect(watched).toEqual([{ gameId: 42, at: 405 }]);
  });

  test("tells the game in order, what went the player's way among the deaths", async () => {
    const { watched } = serve();
    review(
      game({
        deaths: [death({ at: 405 })],
        feed: [
          { kind: "kill", at: 200, victim: "MonkeyKing", streak: 2, ace: false },
          { kind: "assist", at: 300, victim: "MonkeyKing" },
          { kind: "objective", at: 600, objective: "baron", ours: true, stolen: true, count: 1 },
          { kind: "objective", at: 700, objective: "tower", ours: false, stolen: false, count: 1 },
        ],
        team_kills: kills(900, [true, true, true, false]),
      }),
    );

    const shown = await screen.findByRole("region", { name: "Game review" });
    const rows = within(within(shown).getByRole("list", { name: "Timeline" }))
      .getAllByRole("listitem")
      .filter((li) => li.parentElement?.className === "deaths");
    expect(
      rows.map((r) => [
        r.className,
        r.querySelector(".time")?.textContent,
        r.querySelector(".what")?.textContent ?? null,
      ]),
    ).toEqual([
      ["line ours", "3:20", "Killed Wukong"],
      ["line ours", "5:00", "Assist on Wukong"],
      ["line death", "6:45", "Killed by Wukong"],
      ["line ours", "10:00", "Stole Baron"],
      ["line theirs", "11:40", "Lost a tower"],
      ["line ours", "15:03", "Won a fight 3 for 1"],
    ]);
    expect(rows[0]?.querySelector(".call")?.textContent).toBe("Double kill");

    fireEvent.click(within(rows[3] as HTMLElement).getByRole("button", { name: "Watch from 9:45" }));
    expect(await screen.findByText("Playing from 9:45")).toBeTruthy();
    expect(watched).toEqual([{ gameId: 42, at: 600 }]);
  });

  test("downloads the replay and plays from the moment in one click, saying each step", async () => {
    const download = gate();
    serve({ steps: [{ step: "downloading" }], until: download.until });
    review(game({ deaths: [death({ at: 405 }), death({ at: 900 })] }));
    const watch = await screen.findByRole("button", { name: "Watch from 6:30" });
    fireEvent.click(watch);

    expect(await screen.findByText("Downloading replay…")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Watch from 14:45" }) as HTMLButtonElement).disabled).toBe(true);
    download.open();
    expect(await screen.findByText("Playing from 6:30")).toBeTruthy();
    expect((watch as HTMLButtonElement).disabled).toBe(false);
  });

  test("says plainly when the replay cannot open or jump", async () => {
    serve({ ends: "unavailable" });
    review(game({ deaths: [death()] }));
    fireEvent.click(await screen.findByRole("button", { name: /Watch from/ }));
    expect(await screen.findByText("Replay not available for this game")).toBeTruthy();
    cleanup();

    serve({ steps: [{ step: "opening" }], ends: new Error("the replay's API did not answer") });
    review(game({ deaths: [death()] }));
    fireEvent.click(await screen.findByRole("button", { name: /Watch from/ }));
    expect(await screen.findByText("Could not jump.")).toBeTruthy();
  });

  test("offers the game's one thing as the next focus goal", async () => {
    const { goals } = serve();
    review(game({ deaths: [death({ at: 190 }), death({ at: 560 })] }), { online: true });
    const card = await screen.findByRole("region", { name: "The one thing" });
    expect(card.textContent).toContain("You died 2 times before 10:00, at 3:10, 9:20.");
    fireEvent.click(
      within(card).getByRole("button", { name: "Make “At most 1 death before 10 minutes” my focus goal" }),
    );
    expect(await screen.findByText("Goal set.")).toBeTruthy();
    expect(goals).toEqual([{ kind: "deaths_before_ten", max: 1 }]);
  });

  test("calls a game without deaths clean, and without a game id offers no replay", async () => {
    serve();
    review(game({ game_id: null, opponent: null, won: null }));
    const shown = await screen.findByRole("region", { name: "Game review" });
    expect(shown.textContent).toMatch(/^Ahri\s+· 30:34How the game went.*No deaths\.$/);
    cleanup();

    review(game({ game_id: null, deaths: [death()] }));
    await screen.findByRole("region", { name: "Game review" });
    expect(screen.queryByRole("button", { name: /Watch from/ })).toBeNull();
  });

  test("goes from a mark on the gold chart to its line of the timeline, and says who fought", async () => {
    serve();
    const kill = (at: number, ours: boolean, who: number[]) => ({ at, ours, mine: who.includes(1), who, spot: null });
    review(
      game({
        seconds: 1200,
        gold_lead: Array.from({ length: 20 }, (_, i) => (i >= 10 ? 2_000 : 0)),
        cast: [
          { id: 1, champion: "Ahri", ours: true, me: true },
          { id: 2, champion: "Jinx", ours: true, me: false },
          { id: 6, champion: "Zed", ours: false, me: false },
          { id: 7, champion: "MonkeyKing", ours: false, me: false },
        ],
        team_kills: [kill(600_000, true, [6, 1, 2]), kill(603_000, false, [2, 7]), kill(606_000, true, [7, 1])],
        feed: [
          { kind: "kill", at: 600, victim: "Zed", streak: 1, ace: false },
          { kind: "kill", at: 606, victim: "MonkeyKing", streak: 2, ace: false },
        ],
        deaths: [death({ at: 300 })],
      }),
    );
    const shown = await screen.findByRole("region", { name: "Game review" });
    const lines = () => [...shown.querySelectorAll(".deaths > li")];
    expect(lines().map((li) => li.querySelector(".sides")?.textContent)).toContain("AhriJinxZed");
    const fight = lines().find((li) => li.querySelector(".what")?.textContent?.includes("fight"));
    expect([...(fight?.querySelectorAll(".sides > span") ?? [])].map((side) => side.textContent)).toEqual([
      "AhriJinx",
      "ZedWukong",
    ]);
    expect([...(fight?.querySelectorAll(".sides .died") ?? [])].map((el) => el.textContent)).toEqual([
      "Jinx",
      "Zed",
      "Wukong",
    ]);
    expect(shown.querySelector(".deaths > .picked")).toBeNull();
    fireEvent.click(await waitFor(() => shown.querySelector(".pin") as HTMLElement));
    await waitFor(() => expect(shown.querySelector(".deaths > .picked")).toBe(fight));
  });

  test("leaves the badges to the game's highlights", async () => {
    serve();
    review(game({ badges: [penta] }));
    await screen.findByRole("region", { name: "Game review" });
    expect(screen.queryByText("Penta")).toBeNull();
  });

  test("films the game's highlights from one click and lists each clip", async () => {
    const filmed = gate();
    const [first, second] = ["C:/Videos/Crit/42-1.webm", "C:/Videos/Crit/42-2.webm"];
    serve(
      {},
      {
        steps: [
          { step: "downloading" },
          { step: "opening" },
          { step: "filming", made: [], total: 2 },
          { step: "filming", made: [first], total: 2 },
        ],
        until: filmed.until,
      },
    );
    review(game());
    const clips = within(await screen.findByRole("region", { name: "Game review" }));
    const make = clips.getByRole("button", { name: "Make highlight clips" }) as HTMLButtonElement;
    fireEvent.click(make);

    expect(await clips.findByText("1 of 2 clips made…")).toBeTruthy();
    expect(clips.getByText(first)).toBeTruthy();
    expect(make.disabled).toBe(true);
    filmed.open();
    expect(await clips.findByText("1 of 2 clips made, in your Videos folder under Crit.")).toBeTruthy();
    expect(make.disabled).toBe(false);
    expect(clips.queryByText(second)).toBeNull();
  });

  test("says why clips stopped or could not start", async () => {
    const step = (made: string[]): ReplayStep => ({ step: "filming", made, total: 2 });
    serve({}, { steps: [step([]), step(["a"])], ends: new Error("the game took too long to record the clip") });
    review(game());
    fireEvent.click(await screen.findByRole("button", { name: "Make highlight clips" }));
    expect(await screen.findByText("1 of 2 clips made. Stopped early.")).toBeTruthy();
    cleanup();

    serve({}, { ends: new Error("no kills in this game to make clips of") });
    review(game());
    fireEvent.click(await screen.findByRole("button", { name: "Make highlight clips" }));
    expect(await screen.findByText("Could not make clips.")).toBeTruthy();
    cleanup();

    serve({}, { steps: [{ step: "downloading" }], ends: "unavailable" });
    review(game());
    fireEvent.click(await screen.findByRole("button", { name: "Make highlight clips" }));
    expect(await screen.findByText("Replay not available for this game")).toBeTruthy();
  });

  test("puts a game on the boards, and says why it could not", async () => {
    const board = {
      id: "jungle-cs-10",
      role: "JUNGLE",
      title: "Jungle CS by 10 minutes",
      unit: "count",
      better: "higher",
      players: 9,
      top: [],
      yours: { rank: 3, value: 71, champion: 62, name: null },
    };
    const answers: [unknown, RegExp][] = [
      [{ kind: "placed", boards: [board] }, /^On the boards: #3 of 9 for jungle cs by 10 minutes\./],
      [{ kind: "not_yet" }, /^Try again in a few minutes\.$/],
      [{ kind: "rejected", reason: "only ranked games go on the boards" }, /^Not taken: only ranked games/],
    ];
    for (const [answer, text] of answers) {
      submitted = answer;
      serve();
      review(game({ champion: "MonkeyKing" }), { online: true });
      fireEvent.click(await screen.findByRole("button", { name: "Put this game on the boards" }));
      await waitFor(() =>
        expect([...document.querySelectorAll(".toast span")].at(-1)?.textContent?.trim()).toMatch(text),
      );
      cleanup();
    }
    serve();
    review(game({ player: null }), { online: true });
    await screen.findByRole("region", { name: "Game review" });
    expect(screen.queryByRole("button", { name: "Put this game on the boards" })).toBeNull();
  });

  test("owns up when a game cannot be sent", async () => {
    mockIPC(
      (cmd) => {
        if (cmd === "benchmark") return null;
        throw "network down";
      },
      { shouldMockEvents: true },
    );
    review(game({ champion: "MonkeyKing" }), { online: true });
    fireEvent.click(await screen.findByRole("button", { name: "Put this game on the boards" }));
    expect(await screen.findByText("Could not send the game.")).toBeTruthy();
  });

  test("offline, keeps the boards button off and reads the game without usual numbers", async () => {
    const asked: string[] = [];
    mockIPC(
      (cmd) => {
        asked.push(cmd);
        throw new Error(`unexpected ${cmd}`);
      },
      { shouldMockEvents: true },
    );
    review(game({ cs: Array.from({ length: 30 }, (_, i) => (i + 1) * 3) }));
    const button = await screen.findByRole("button", { name: "Put this game on the boards" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(asked).toEqual([]);
  });
});

const penta = { id: "penta", title: "Penta", description: "A pentakill" };
const highlights = (g: GameRecord, props: { badges?: Badge[]; rarity?: Map<string, Rarity>; streak?: number } = {}) =>
  render(() => <GameHighlights game={g} badges={props.badges ?? []} rarity={props.rarity} streak={props.streak} />);

describe("GameHighlights", () => {
  test("shows the badges earned in the game, with how rare each is", () => {
    highlights(game(), { badges: [penta] });
    expect(screen.getByRole("list", { name: "Goal and badges" }).textContent).toBe("PentaA pentakill");
    cleanup();

    highlights(game(), { badges: [penta], rarity: rarities([{ badge: penta, games: 8, of: 12_000 }]) });
    const rare = screen.getByRole("list", { name: "Goal and badges" });
    expect(rare.querySelector(".rarity")?.textContent).toBe("legendary1 in 1,500 games");
  });

  test("leads with how the focus goal went: the number, met or missed, the goal and the run it extends", () => {
    const met = { goal: { kind: "cs_at_ten", target: 70 }, value: 74, met: true } as const;
    highlights(game({ goal: met }), { badges: [penta], streak: 4 });
    const [goal, plate] = within(screen.getByRole("list", { name: "Goal and badges" })).getAllByRole("listitem");
    expect(goal?.getAttribute("aria-label")).toBe("Focus goal");
    expect(
      goal?.textContent,
      "a plate as the badges are: its name and number, how it went, then the goal in a sentence",
    ).toBe("Focus goal74Met70 CS by 10 minutes4 in a row");
    expect(goal?.className).toContain("plate");
    expect(goal?.querySelector(".call")?.className).toBe("call better");
    expect(plate?.textContent).toBe("PentaA pentakill");
    cleanup();

    const missed = { goal: { kind: "cs_per_minute", target: 7 }, value: 6.44, met: false } as const;
    highlights(game({ goal: missed }), { streak: 0 });
    const tile = screen.getByRole("listitem", { name: "Focus goal" });
    expect(tile.textContent).toBe("Focus goal6.4Missed7 CS per minute");
    expect(tile.className).toContain("worse");
    cleanup();

    highlights(game({ goal: { ...met, value: 75 } }), { streak: 1 });
    expect(screen.getByRole("listitem", { name: "Focus goal" }).textContent, "a run of one is no run").not.toContain(
      "in a row",
    );
  });

  test("shows nothing for a game that earned neither, or holds no badges at all", () => {
    highlights(game({ badges: [] }));
    expect(screen.queryByRole("list")).toBeNull();
    cleanup();
    highlights(game({ badges: null }));
    expect(screen.queryByRole("list")).toBeNull();
  });
});
