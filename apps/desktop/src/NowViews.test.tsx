import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import userEvent from "@testing-library/user-event";
import { createSignal } from "solid-js";
import { afterEach, describe, expect, test } from "vitest";
import { AfterNow, DraftNow, duelOf, GameNow, LoadingNow } from "./NowViews";
import { ahriBuild, catalog, liveView, midDraft, snapshot } from "./testing/fixtures";
import { death, game, scoreboard, scoreboardTeams, scoreLine } from "./testing/games";
import { own } from "./testing/timelines";
import { tierRows } from "./tier";
import type { Badge, Duel, DuelLive, DuelView, GameRecord, LivePlayer, Role, ScoreTeam } from "./types";

afterEach(async () => {
  cleanup();
  // The review's clips stop listening asynchronously; let them finish before the event mock goes.
  await new Promise((resolve) => setTimeout(resolve, 0));
  clearMocks();
});

const players: LivePlayer[] = [
  { riot_id: null, champion: "Ahri", position: "MIDDLE", ally: true, is_me: true, skin: null },
  { riot_id: null, champion: "MonkeyKing", position: "MIDDLE", ally: false, is_me: false, skin: null },
];

function serve() {
  mockIPC((cmd) => {
    switch (cmd) {
      case "build":
        return ahriBuild("MIDDLE");
      case "benchmark":
        return null;
      case "matchups":
      case "games":
        return [];
      case "goals":
        return { goal: { kind: "deaths", max: 4 }, results: [], streak: 0 };
      case "timelines": {
        const badges = [{ id: "matrix", title: "Matrix", description: "Dodged 10 skillshots at the last moment" }];
        return { available: true, missing: 0, games: [own(1, { badges }), own(2, { badges })] };
      }
    }
    throw new Error(`unexpected command ${cmd}`);
  });
}

const regions = () =>
  screen
    .getAllByRole("region")
    .map((r) => r.getAttribute("aria-label"))
    .filter((name) => ["Your game", "Build", "Lane plan", "Live game"].includes(name ?? ""));

describe("GameNow", () => {
  test("puts the player's champion, goal and badge runs, their build and their lane above both teams", async () => {
    serve();
    render(() => (
      <GameNow
        players={players}
        live={null}
        catalog={catalog}
        rank="ALL"
        region="EUW1"
        favourites={new Map()}
        rarity={new Map()}
        onOpen={() => {}}
        onOpenPlayer={() => {}}
      />
    ));

    const stage = within(screen.getByRole("region", { name: "Your game" }));
    expect(stage.getByRole("heading", { name: "Ahri" })).toBeTruthy();
    expect((await stage.findByRole("region", { name: "Focus goal" })).textContent).toBe(
      "Focus goalAt most 4 deaths in the game",
    );
    expect((await stage.findByRole("region", { name: "Badge runs" })).textContent).toBe("Badge runsMatrix2 in a row");
    expect(await screen.findByText("Mid · 4,000 games")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "vs Wukong" })).toBeTruthy();
    expect(regions()).toEqual(["Your game", "Build", "Lane plan", "Live game"]);
  });

  test("becomes a live screen: the numbers on the stage, then what changes most first, then the build, lane and teams", async () => {
    serve();
    render(() => (
      <GameNow
        players={players}
        live={liveView()}
        catalog={catalog}
        rank="ALL"
        region="EUW1"
        favourites={new Map()}
        rarity={new Map()}
        onOpen={() => {}}
        onOpenPlayer={() => {}}
      />
    ));

    const stage = within(screen.getByRole("region", { name: "Your game" }));
    expect(stage.getByRole("region", { name: "Your numbers" }).textContent).toContain("K / D / A3 / 2 / 1");
    expect(await screen.findByText("Mid · 4,000 games")).toBeTruthy();
    const order = screen
      .getAllByRole("region")
      .map((r) => r.getAttribute("aria-label"))
      .filter((name) =>
        ["Pace", "Timeline", "Items", "Deaths", "Build", "Lane plan", "Live game"].includes(name ?? ""),
      );
    expect(order).toEqual(["Pace", "Timeline", "Items", "Deaths", "Build", "Lane plan", "Live game"]);
    const wukong = screen.getByRole("region", { name: "Timeline" }).querySelector(".mark img");
    expect(wukong?.getAttribute("src")).toContain("tiles/MonkeyKing_0.jpg");
  });

  test("tells how the enemy five's damage splits above the items, from this patch's games", async () => {
    const annie = {
      ...(catalog.champions[0] as (typeof catalog.champions)[number]),
      id: 1,
      slug: "Annie",
      name: "Annie",
    };
    const row = (champion: number, damage: [number, number, number]) => ({
      champion,
      role: "MIDDLE" as const,
      games: 1_000,
      wins: 500,
      damage,
    });
    const rows = [row(103, [2_000, 16_000, 2_000]), row(62, [18_000, 1_000, 1_000]), row(1, [0, 20_000, 0])];
    mockIPC((cmd) => {
      if (cmd === "stats") return { mocked: false, snapshot: { ...snapshot, rows } };
      if (cmd === "goals") return { goal: { kind: "deaths", max: 4 }, results: [], streak: 0 };
      if (cmd === "build") return ahriBuild("MIDDLE");
      if (cmd === "timelines") return { available: true, missing: 0, games: [] };
      return cmd === "benchmark" ? null : [];
    });
    const enemy = (champion: string): LivePlayer => ({
      riot_id: null,
      champion,
      position: null,
      ally: false,
      is_me: false,
      skin: null,
    });
    const against = {
      armor: 60,
      magic_resist: 40,
      options: [
        {
          item: { id: 3075, name: "Thornmail", gold: 2_450 },
          effect: {
            physical_dealt: null,
            magic_dealt: null,
            physical_taken: { before: 500, after: 440 },
            magic_taken: null,
            health: null,
          },
        },
      ],
    };
    render(() => (
      <GameNow
        players={[...players, enemy("Ahri"), enemy("Annie"), enemy("Nobody")]}
        live={liveView({ against })}
        catalog={{ ...catalog, champions: [...catalog.champions, annie] }}
        rank="ALL"
        region="EUW1"
        favourites={new Map()}
        rarity={new Map()}
        onOpen={() => {}}
        onOpenPlayer={() => {}}
      />
    ));
    // 20,000 physical, 37,000 magic and 3,000 true of the 60,000 the three on record deal.
    const label = await screen.findByText("Their damage in ranked games");
    expect(label.parentElement?.textContent).toBe("Their damage in ranked games33% physical62% magic5% true");
  });

  test("shows only the teams when the player is not among them", () => {
    serve();
    render(() => (
      <GameNow
        players={players.slice(1)}
        live={null}
        catalog={catalog}
        rank="ALL"
        region="EUW1"
        favourites={new Map()}
        rarity={new Map()}
        onOpen={() => {}}
        onOpenPlayer={() => {}}
      />
    ));
    expect(regions()).toEqual(["Live game"]);
  });

  test("sets the player's champion in the skin they wear, or their favourite in place of the default", () => {
    serve();
    const stage = (skin: number) => {
      cleanup();
      render(() => (
        <GameNow
          players={[
            { ...(players[0] as LivePlayer), skin },
            { ...(players[1] as LivePlayer), skin: 5 },
          ]}
          live={null}
          catalog={catalog}
          rank="ALL"
          region="EUW1"
          favourites={new Map([["Ahri", 7]])}
          rarity={new Map()}
          onOpen={() => {}}
          onOpenPlayer={() => {}}
        />
      ));
      const art = (name: string) => screen.getByRole("region", { name }).querySelector("img")?.getAttribute("src");
      return [art("Your game"), art("Live game")].map((src) => src?.split("/").slice(-2).join("/"));
    };

    expect(stage(14)).toEqual(["splash/Ahri_14.jpg", "tiles/Ahri_14.jpg"]);
    expect(stage(0), "the team shows the skin worn").toEqual(["splash/Ahri_7.jpg", "tiles/Ahri_0.jpg"]);
  });
});

describe("LoadingNow", () => {
  test("holds the stage on the player's champion, with both teams as champion select left them", async () => {
    serve();
    render(() => <LoadingNow select={midDraft()} catalog={catalog} favourites={new Map()} />);
    const stage = screen.getByRole("region", { name: "Loading in" });
    expect(within(stage).getByRole("heading", { name: "Ahri" })).toBeTruthy();
    expect(within(stage).getByText("Loading in")).toBeTruthy();
    expect(stage.querySelector<HTMLImageElement>(".stage-art")?.src).toContain("Ahri_14");
    expect(within(stage).getByRole("status", { name: "Loading" })).toBeTruthy();
    expect(await within(stage).findByText("Focus goal")).toBeTruthy();
    // A champion the catalog does not know, and a player with none, are left out.
    const names = (label: string) =>
      within(screen.getByRole("list", { name: label }))
        .getAllByRole("listitem")
        .map((li) => li.textContent);
    expect(names("Your team")).toEqual(["Ahri", "Wukong"]);
    expect(names("Enemy team")).toEqual(["Wukong"]);
    expect(screen.getByRole("list", { name: "Your team" }).querySelector(".me")?.textContent).toBe("Ahri");
  });

  test("without a champion select seen, says only that the game is loading", () => {
    serve();
    render(() => <LoadingNow select={null} catalog={catalog} favourites={new Map()} />);
    expect(screen.getByRole("heading", { name: "Loading in" })).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
    cleanup();

    // A select with no pick of the player's and no enemy shown: the title, and the one team.
    const select = midDraft();
    select.allies = select.allies.map((p) => ({ ...p, is_me: false }));
    select.enemies = select.enemies.map((p) => ({ ...p, champion: null }));
    render(() => <LoadingNow select={select} catalog={catalog} favourites={new Map()} />);
    expect(screen.getByRole("heading", { name: "Loading in" })).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Enemy team" })).toBeNull();
    expect(screen.getByRole("list", { name: "Your team" })).toBeTruthy();
  });
});

describe("DraftNow", () => {
  // Ahri is played mid most this patch, and support too.
  const both = {
    ...snapshot,
    rows: [...snapshot.rows, { champion: 103, role: "UTILITY" as const, games: 900, wins: 470 }],
  };

  function draft(position: Role | null, mainRoles: Role[], mock = false) {
    const asked: Role[] = [];
    mockIPC((cmd, args) => {
      if (cmd === "build") {
        const role = (args as { role: Role }).role;
        asked.push(role);
        return ahriBuild(role);
      }
      if (cmd === "my_champions" || cmd === "matchups" || cmd === "games") return [];
      throw new Error(`unexpected command ${cmd}`);
    });
    const select = midDraft();
    select.allies = select.allies.map((p) => (p.is_me ? { ...p, position } : p));
    render(() => (
      <DraftNow
        select={select}
        catalog={catalog}
        snapshot={both}
        rows={tierRows(catalog, both)}
        mainRoles={mainRoles}
        rank="ALL"
        favourites={new Map()}
        mock={mock}
        onOpen={() => {}}
      />
    ));
    return asked;
  }

  test("offers the imports with real numbers only: a made-up build is shown, never imported", async () => {
    draft("TOP", ["TOP"], true);
    await screen.findByRole("button", { name: "Top" });
    expect(screen.queryByRole("button", { name: "Import runes" })).toBeNull();
    cleanup();
    draft("TOP", ["TOP"]);
    expect(await screen.findByRole("button", { name: "Import runes" })).toBeTruthy();
  });
  /** The build's role buttons, in order, and which is open. */
  const tabs = async () => {
    await screen.findByRole("button", { name: "Mid" });
    return screen
      .getAllByRole("button")
      .filter((b) => ["Top", "Mid", "Support"].includes(b.textContent ?? ""))
      .map((b) => [b.textContent, b.className]);
  };

  test("puts the bans to consider above the pick and its build", async () => {
    mockIPC((cmd) => {
      if (cmd === "build") return ahriBuild("TOP");
      if (cmd === "my_champions" || cmd === "matchups" || cmd === "games" || cmd === "my_bans") return [];
      throw new Error(`unexpected command ${cmd}`);
    });
    const draft = midDraft();
    const select = {
      ...draft,
      allies: draft.allies.map((p) => (p.is_me ? { ...p, acting: "ban" as const } : { ...p, champion: null })),
      enemies: draft.enemies.map((p) => ({ ...p, champion: null, pick: "none" as const })),
      ally_bans: [],
      enemy_bans: [],
    };
    render(() => (
      <DraftNow
        select={select}
        catalog={catalog}
        snapshot={both}
        rows={tierRows(catalog, both)}
        mainRoles={[]}
        rank="ALL"
        favourites={new Map()}
        onOpen={() => {}}
      />
    ));
    const bans = await screen.findByRole("list", { name: "Bans to consider" });
    const pick = screen.getByRole("region", { name: "Your pick" });
    expect(bans.compareDocumentPosition(pick) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test("marks the ban that takes the champion the player had selected, until they select another", async () => {
    mockIPC((cmd) => {
      if (cmd === "build") return ahriBuild("TOP");
      if (cmd === "my_champions" || cmd === "matchups" || cmd === "games") return [];
      throw new Error(`unexpected command ${cmd}`);
    });
    const [select, setSelect] = createSignal({ ...midDraft(), enemy_bans: [] as number[] });
    render(() => (
      <DraftNow
        select={select()}
        catalog={catalog}
        snapshot={both}
        rows={tierRows(catalog, both)}
        mainRoles={[]}
        rank="ALL"
        favourites={new Map()}
        onOpen={() => {}}
      />
    ));
    expect(screen.getByRole("region", { name: "Your pick" }).textContent).toBe("Ahri");
    expect(screen.queryByRole("region", { name: "Your pick was banned" })).toBeNull();

    setSelect({ ...midDraft(), enemy_bans: [103] });
    const struck = await screen.findByRole("region", { name: "Your pick was banned" });
    expect(struck.textContent).toBe("AhriBanned");
    expect(screen.queryByRole("region", { name: "Your pick" }), "no build for a champion that is gone").toBeNull();
    expect(screen.getByRole("region", { name: "Picks for you" })).toBeTruthy();

    const next = midDraft();
    next.allies = next.allies.map((p) => (p.is_me ? { ...p, champion: 62 } : { ...p, champion: null }));
    setSelect({ ...next, ally_bans: [], enemy_bans: [103] });
    expect((await screen.findByRole("region", { name: "Your pick" })).textContent).toBe("Wukong");
    expect(screen.queryByRole("region", { name: "Your pick was banned" })).toBeNull();
  });

  test("opens the build on the assigned lane, else on the player's own role the champion is played in", async () => {
    draft("TOP", ["UTILITY"]);
    expect(await tabs()).toEqual([
      ["Top", "active"],
      ["Support", ""],
      ["Mid", ""],
    ]);
    cleanup();

    const asked = draft(null, ["JUNGLE", "UTILITY"]);
    expect(await tabs()).toEqual([
      ["Support", "active"],
      ["Mid", ""],
    ]);
    expect(asked[0]).toBe("UTILITY");
    cleanup();

    draft(null, []);
    expect(await tabs()).toEqual([
      ["Mid", "active"],
      ["Support", ""],
    ]);
  });
});

describe("AfterNow", () => {
  const penta = { id: "penta", title: "Penta", description: "A pentakill" };
  const met = { goal: { kind: "deaths", max: 3 }, value: 2, met: true } as const;

  function serveAfter() {
    const asked: string[] = [];
    mockIPC(
      (cmd) => {
        asked.push(cmd);
        switch (cmd) {
          case "goals":
            return { goal: met.goal, results: [met, met, met], streak: 3 };
          case "recorded_teams":
            return scoreboardTeams();
          case "benchmark":
            return null;
        }
        throw new Error(`unexpected command ${cmd}`);
      },
      { shouldMockEvents: true },
    );
    return asked;
  }

  const afterGame = (g: GameRecord, badges: Badge[] = []) =>
    render(() => (
      <AfterNow
        game={g}
        catalog={catalog}
        online={false}
        favourites={new Map()}
        badges={badges}
        rarity={new Map()}
        onChange={() => {}}
        onDone={() => {}}
      />
    ));
  const thirds = () =>
    [...screen.getByRole("region", { name: "Result" }).querySelectorAll(".third")].map((t) => t.textContent);

  test("leads with the result and the player's line, then the goal and badges, both teams, and the review", async () => {
    serveAfter();
    afterGame(game({ teams: scoreboard(), goal: met, badges: [penta], seconds: 1694 }), [penta]);

    expect(screen.getByRole("heading", { name: "Victory" })).toBeTruthy();
    expect(thirds()).toEqual(["Ahri28:14", "K / D / A5 / 2 / 9", "CS211 · 7.5/min", "Vision21"]);
    const run = await screen.findByText("3 in a row");
    expect(run.closest("li")?.getAttribute("aria-label")).toBe("Focus goal");
    const highlights = screen.getByRole("list", { name: "Goal and badges" });
    expect(highlights.textContent).toContain("PentaA pentakill");
    const [ours] = await screen.findAllByRole("table");

    const order = [
      screen.getByRole("region", { name: "Result" }),
      highlights,
      ours as HTMLElement,
      screen.getByRole("region", { name: "Game review" }),
    ];
    order.slice(1).forEach((later, i) => {
      expect(order[i]?.compareDocumentPosition(later), `${later.tagName} comes after`).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
    });
  });

  test("falls back on the farm and deaths it recorded, and implies nothing it does not know", async () => {
    const asked = serveAfter();
    afterGame(game({ deaths: [death(), death({ at: 900 })] }));

    expect(thirds()).toEqual(["Ahri30:34", "CS/min6.9", "Deaths2"]);
    expect(await screen.findByRole("region", { name: "Game review" })).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Goal and badges" }), "no goal, no badge data").toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
    expect(asked).not.toContain("recorded_teams");
  });
});

describe("a game off Summoner's Rift", () => {
  function serveMode() {
    const asked: { cmd: string; args: unknown }[] = [];
    mockIPC(
      (cmd, args) => {
        asked.push({ cmd, args });
        switch (cmd) {
          case "build":
            return { ...ahriBuild("MIDDLE"), role: null, mode: "aram", alternatives: [] };
          case "mode_stats":
            return {
              patch: "16.23",
              mode: "aram",
              total_matches: 1000,
              rows: [
                { champion: 103, games: 400, wins: 200 },
                { champion: 62, games: 300, wins: 180 },
              ],
            };
          case "stats":
            return { mocked: false, snapshot };
          case "recorded_teams":
            return scoreboardTeams();
          case "games":
            return [];
        }
        throw new Error(`unexpected command ${cmd}`);
      },
      { shouldMockEvents: true },
    );
    return asked;
  }
  const aram = () => {
    const select = midDraft();
    return {
      ...select,
      queue_id: 450,
      mode: "aram" as const,
      bench: [62],
      allies: select.allies.map((p) => ({ ...p, position: null })),
      enemies: select.enemies.map((p) => ({ ...p, champion: null })),
      ally_bans: [],
      enemy_bans: [],
    };
  };

  test("champion select ranks the bench and gives the mode's build, with no bans, lanes or pool picks", async () => {
    const asked = serveMode();
    render(() => (
      <DraftNow
        select={aram()}
        catalog={catalog}
        snapshot={snapshot}
        rows={tierRows(catalog, snapshot)}
        mainRoles={["MIDDLE"]}
        rank="ALL"
        favourites={new Map()}
        onOpen={() => {}}
      />
    ));

    const bench = await screen.findByRole("region", { name: "Bench" });
    expect(within(bench).getByText("Wukong")).toBeTruthy();
    expect(within(bench).getByText("60.0%")).toBeTruthy();
    expect(
      within(bench).getByText("Wins more than Ahri"),
      "Wukong wins more in ARAM than the champion held",
    ).toBeTruthy();
    expect(await screen.findByText("Import runes")).toBeTruthy();
    expect(asked.find((a) => a.cmd === "build")?.args).toEqual({ slug: "Ahri", role: null, rank: "ALL", mode: "aram" });
    expect(screen.queryByText("Enemy team"), "ARAM hides the enemy until the game").toBeNull();
    expect(screen.queryByText("Bans")).toBeNull();
    expect(screen.queryByRole("button", { name: "Mid" }), "a mode without lanes has no role tabs").toBeNull();
    expect(asked.map((a) => a.cmd)).not.toContain("my_champions");
  });

  test("the live screen gives the mode's build and leaves out the lane, the focus goal and the ranked forecast", async () => {
    const asked = serveMode();
    render(() => (
      <GameNow
        players={players.map((p) => ({ ...p, position: null }))}
        live={liveView({ mode: "aram" })}
        catalog={catalog}
        rank="ALL"
        region="EUW1"
        favourites={new Map()}
        rarity={new Map()}
        onOpen={() => {}}
        onOpenPlayer={() => {}}
      />
    ));

    expect(await screen.findByText(/ARAM · /)).toBeTruthy();
    expect(asked.find((a) => a.cmd === "build")?.args).toEqual({ slug: "Ahri", role: null, rank: "ALL", mode: "aram" });
    expect(screen.queryByRole("region", { name: "Lane plan" })).toBeNull();
    const cmds = asked.map((a) => a.cmd);
    expect(cmds).not.toContain("goals");
    expect(cmds).not.toContain("matchups");
  });

  /** The fixture's scoreboard with each side filled to five. */
  const fives = (): [ScoreTeam, ScoreTeam] => {
    const fill = (team: ScoreTeam): ScoreTeam => ({
      ...team,
      players: [...team.players, ...Array.from({ length: 5 - team.players.length }, () => scoreLine({}))],
    });
    const [blue, red] = scoreboard();
    return [fill(blue), fill(red)];
  };

  test("after the game, the result names the mode and the review leaves out what is measured by lane", async () => {
    const asked = serveMode();
    render(() => (
      <AfterNow
        game={{ ...game({ champion: "Ahri", won: true, teams: fives() }), mode: "aram", role: null }}
        catalog={catalog}
        online
        favourites={new Map()}
        badges={[]}
        rarity={new Map()}
        onChange={() => {}}
        onDone={() => {}}
      />
    ));

    const result = screen.getByRole("region", { name: "Result" });
    expect(within(result).getByText("ARAM")).toBeTruthy();
    expect(within(result).queryByText("Vision"), "wards say nothing off the Rift").toBeNull();
    expect(screen.getByRole("region", { name: "Game review" })).toBeTruthy();
    const part = screen.getByRole("region", { name: "Your part in the game" });
    expect(within(part).getAllByRole("listitem")[0]?.textContent).toBe("Kills and assists14100%1st of 5");
    expect(within(part).getByText("Deaths").parentElement?.textContent).toBe("Deaths214%1st of 5");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(asked.map((a) => a.cmd)).not.toContain("benchmark");
  });

  test("Arena shows no build and no rates, in champion select and in the game", async () => {
    const asked = serveMode();
    render(() => (
      <DraftNow
        select={{ ...aram(), queue_id: 1700, mode: "arena" }}
        catalog={catalog}
        snapshot={snapshot}
        rows={tierRows(catalog, snapshot)}
        mainRoles={["MIDDLE"]}
        rank="ALL"
        favourites={new Map()}
        onOpen={() => {}}
      />
    ));
    expect(await screen.findByText(/Riot does not allow win rates for Arena/)).toBeTruthy();
    expect(screen.queryByText("Import runes"), "Arena has no runes").toBeNull();
    cleanup();

    render(() => (
      <GameNow
        players={players.map((p) => ({ ...p, position: null }))}
        live={liveView({ mode: "arena" })}
        catalog={catalog}
        rank="ALL"
        region="EUW1"
        favourites={new Map()}
        rarity={new Map()}
        onOpen={() => {}}
        onOpenPlayer={() => {}}
      />
    ));
    expect(await screen.findByText("Arena")).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const cmds = asked.map((a) => a.cmd);
    expect(cmds).not.toContain("build");
    expect(cmds).not.toContain("mode_stats");
  });

  test("a special mode shows no build, since no numbers stand behind one", async () => {
    const asked = serveMode();
    render(() => (
      <DraftNow
        select={{ ...aram(), queue_id: 900, mode: "other" }}
        catalog={catalog}
        snapshot={snapshot}
        rows={tierRows(catalog, snapshot)}
        mainRoles={["MIDDLE"]}
        rank="ALL"
        favourites={new Map()}
        onOpen={() => {}}
      />
    ));
    expect(await screen.findByRole("region", { name: "Bench" })).toBeTruthy();
    expect(asked.map((a) => a.cmd)).not.toContain("build");
    expect(asked.map((a) => a.cmd)).not.toContain("mode_stats");
  });
});

describe("a duel's game", () => {
  const duel: Duel = {
    id: "d",
    challenger: { puuid: "them", name: "Mako" },
    opponent: { puuid: "me", name: "Fennec" },
    terms: { rule: "CLASSIC", champions: { kind: "each", challenger: 62, opponent: 103 }, runes: [8112] },
    state: "accepted",
    ranked: false,
    created_at: 1000,
    winner: null,
    void_reason: null,
    points_change: null,
  };
  const duels = (over: Partial<DuelView>): DuelView => ({
    me: "me",
    stage: "picking",
    live: null,
    runes_worn: false,
    home: {
      incoming: [],
      outgoing: [],
      active: duel,
      last: null,
      queued: false,
      season: { id: "2026-12", starts_at: 0, ends_at: 0, state: "running", players: 30, needed: 20, joined: true },
      standing: null,
      placements: [],
      record: { wins: 0, losses: 0 },
      versus: [],
    },
    ...over,
  });
  function serveDuel() {
    const asked: { cmd: string; args: unknown }[] = [];
    mockIPC((cmd, args) => {
      asked.push({ cmd, args });
      const build = ahriBuild("MIDDLE");
      switch (cmd) {
        case "build":
          return build;
        case "duel_rune_page":
          return { primary: build.primary, secondary: build.secondary, shards: build.shards };
        case "import_duel_runes":
          return "Crit: duel";
        case "hover_champion":
          return true;
        case "stats":
          return { mocked: false, snapshot };
        case "games":
          return [];
      }
      throw new Error(`unexpected command ${cmd}`);
    });
    return asked;
  }
  /** One against one: the player shows Wukong, and the duel is set to Ahri. */
  const select = () => {
    const base = midDraft();
    const me = base.allies.find((p) => p.is_me);
    return {
      ...base,
      queue_id: 0,
      allies: me ? [{ ...me, position: null, champion: 62 }] : [],
      enemies: base.enemies.slice(0, 1),
      ally_bans: [],
      enemy_bans: [],
    };
  };

  test("champion select shows the duel and its set champion and runes, warns off them, and suggests no bans or picks", async () => {
    const asked = serveDuel();
    render(() => (
      <DraftNow
        select={select()}
        catalog={catalog}
        snapshot={snapshot}
        rows={tierRows(catalog, snapshot)}
        mainRoles={["MIDDLE"]}
        rank="ALL"
        favourites={new Map()}
        duels={duels({})}
        onOpen={() => {}}
      />
    ));

    const stage = screen.getByRole("region", { name: "Duel against Mako" });
    expect(
      within(stage)
        .getAllByRole("listitem")
        .slice(0, 3)
        .map((g) => g.querySelector("b")?.textContent),
    ).toEqual(["First blood", "100 CS", "First tower"]);
    const warnings = within(stage).getByRole("alert");
    expect(within(warnings).getByText("This duel is set to Ahri. On Wukong it will not count.")).toBeTruthy();
    expect(within(warnings).getByText(/Your rune page is not the one this duel is set to/)).toBeTruthy();

    const set = screen.getByRole("region", { name: "Set champion" });
    await userEvent.setup().click(within(set).getByRole("button", { name: "Show in client" }));
    expect(asked).toContainEqual({ cmd: "hover_champion", args: { kind: "pick", champion: 103 } });

    expect(await screen.findByText("Set by the duel: both wear this page")).toBeTruthy();
    expect(screen.queryByRole("tab"), "set runes leave one build").toBeNull();
    await userEvent.setup().click(screen.getByRole("button", { name: "Import the duel's runes" }));
    expect(asked).toContainEqual({ cmd: "import_duel_runes", args: { runes: [8112] } });
    const cmds = asked.map((a) => a.cmd);
    expect(cmds).not.toContain("my_champions");
    expect(cmds).not.toContain("import_runes");
    expect(screen.queryByText("Bans")).toBeNull();
  });

  test("on the set champion and page, nothing warns and the set champion is not offered again", () => {
    serveDuel();
    const on = select();
    on.allies = on.allies.map((p) => ({ ...p, champion: 103 }));
    render(() => (
      <DraftNow
        select={on}
        catalog={catalog}
        snapshot={snapshot}
        rows={tierRows(catalog, snapshot)}
        mainRoles={["MIDDLE"]}
        rank="ALL"
        favourites={new Map()}
        duels={duels({ runes_worn: true })}
        onOpen={() => {}}
      />
    ));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("region", { name: "Set champion" })).toBeNull();
  });

  const playing = (live: Partial<DuelLive>) =>
    render(() => (
      <GameNow
        players={players.map((p) => ({ ...p, position: null }))}
        live={liveView()}
        catalog={catalog}
        rank="ALL"
        region="EUW1"
        favourites={new Map()}
        rarity={new Map()}
        rows={tierRows(catalog, snapshot)}
        duels={duels({
          stage: "playing",
          live: {
            champions: ["Ahri", "MonkeyKing"],
            cs: [72, 64],
            first_blood: null,
            first_tower: null,
            verdict: null,
            void_reason: null,
            ...live,
          },
        })}
        onOpen={() => {}}
        onOpenPlayer={() => {}}
      />
    ));

  test("the live screen shows what the duel is played to as it stands, without the lane plan or the focus goal", async () => {
    const asked = serveDuel();
    playing({});
    const stage = screen.getByRole("region", { name: "Duel against Mako" });
    expect(within(stage).getByRole("img", { name: "You 72 CS, Mako 64 CS" })).toBeTruthy();
    expect(within(stage).queryByRole("status"), "nothing is decided").toBeNull();
    expect(screen.queryByRole("region", { name: "Lane plan" })).toBeNull();
    await screen.findByText(/Mid · /);
    expect(asked.find((a) => a.cmd === "build")?.args, "the build is read in the role Ahri is played in most").toEqual({
      slug: "Ahri",
      role: "MIDDLE",
      rank: "ALL",
      mode: "rift",
    });
    expect(asked.map((a) => a.cmd)).not.toContain("goals");
  });

  test("tells the player the moment a goal is theirs and the duel is won", () => {
    serveDuel();
    playing({ first_blood: true, verdict: { won: true, by: "FIRST_BLOOD" } });
    const stage = screen.getByRole("region", { name: "Duel against Mako" });
    expect(stage.className).toContain("won");
    expect(within(stage).getByRole("status").textContent).toBe("Duel wonFirst blood. You beat Mako.");
    expect(within(stage).getByText("You drew it")).toBeTruthy();
  });

  test("warns that the duel does not count once the game is off its terms", () => {
    serveDuel();
    playing({ void_reason: "you played Wukong, and the duel is set to Ahri" });
    const stage = screen.getByRole("region", { name: "Duel against Mako" });
    expect(stage.className).toContain("void");
    expect(within(stage).getByRole("status").textContent).toBe(
      "Duel voidIt does not count: you played Wukong, and the duel is set to Ahri.",
    );
  });

  test("after the game, a one against one made as a duel leads with how the duel went", () => {
    const one = scoreboard();
    const teams = one.map((t) => ({ ...t, players: t.players.slice(0, 1) })) as typeof one;
    const record = { ...game({ champion: "Ahri", won: true, teams }), ended_at: 1_900_000 };
    const settled: Duel = { ...duel, state: "finished", winner: "me", ranked: true, points_change: [-1, 3] };
    const view = duels({ stage: null, home: { ...duels({}).home, active: null, last: settled } });
    expect(duelOf(record, view)?.result).toEqual({ title: "Duel won", line: "You beat Mako. +3 points.", won: true });
    expect(duelOf({ ...record, teams: one }, view), "five against five is no duel").toBeNull();
    expect(
      duelOf({ ...record, ended_at: 9_000_000_000 }, view),
      "a game long after the duel is not its game",
    ).toBeNull();
    expect(duelOf(record, null)).toBeNull();
  });
});

describe("a duel around its game", () => {
  const free: Duel = {
    id: "d",
    challenger: { puuid: "me", name: "Fennec" },
    opponent: { puuid: "them", name: "Mako" },
    terms: { rule: "FIRST_BLOOD", champions: { kind: "free" }, runes: null },
    state: "accepted",
    ranked: false,
    created_at: 1000,
    winner: null,
    void_reason: null,
    points_change: null,
  };
  const home = (over: Partial<DuelView["home"]>): DuelView["home"] => ({
    incoming: [],
    outgoing: [],
    active: free,
    last: null,
    queued: false,
    season: { id: "2026-12", starts_at: 0, ends_at: 0, state: "running", players: 30, needed: 20, joined: true },
    standing: null,
    placements: [],
    record: { wins: 2, losses: 1 },
    versus: [{ opponent: free.opponent, record: { wins: 2, losses: 1 }, last_at: 0 }],
    ...over,
  });

  test("a free duel sets nothing: its champion select shows the duel and the build with every import", async () => {
    mockIPC((cmd) => {
      if (cmd === "build") return ahriBuild("MIDDLE");
      if (cmd === "games") return [];
      throw new Error(`unexpected command ${cmd}`);
    });
    const base = midDraft();
    const select = { ...base, queue_id: 0, enemies: base.enemies.slice(0, 1), ally_bans: [], enemy_bans: [] };
    render(() => (
      <DraftNow
        select={select}
        catalog={catalog}
        snapshot={snapshot}
        rows={tierRows(catalog, snapshot)}
        mainRoles={["MIDDLE"]}
        rank="ALL"
        favourites={new Map()}
        duels={{ me: "me", stage: "picking", live: null, runes_worn: null, home: home({}) }}
        onOpen={() => {}}
      />
    ));

    const stage = screen.getByRole("region", { name: "Duel against Mako" });
    expect(within(stage).getByText("You are 2–1 against them")).toBeTruthy();
    expect(
      within(stage)
        .getAllByRole("listitem")
        .map((g) => g.querySelector("b")?.textContent),
    ).toEqual(["First blood"]);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("region", { name: "Set champion" })).toBeNull();
    expect(await screen.findByRole("button", { name: "Import runes" })).toBeTruthy();
  });

  test("the loading screen of a duel leaves the focus goal out", async () => {
    const asked: string[] = [];
    mockIPC((cmd) => {
      asked.push(cmd);
      return { goal: { kind: "deaths", max: 4 }, results: [], streak: 0 };
    });
    render(() => <LoadingNow select={midDraft()} catalog={catalog} favourites={new Map()} duel />);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.getByRole("region", { name: "Loading in" })).toBeTruthy();
    expect(asked).not.toContain("goals");
  });

  test("the after-game screen leads with the duel's result once the server has it", async () => {
    mockIPC(
      (cmd) => {
        if (cmd === "recorded_teams") return scoreboardTeams();
        if (cmd === "goals") return { goal: null, results: [], streak: 0 };
        if (cmd === "benchmark") return null;
        throw new Error(`unexpected command ${cmd}`);
      },
      { shouldMockEvents: true },
    );
    const both = scoreboard();
    const teams = both.map((t) => ({ ...t, players: t.players.slice(0, 1) })) as typeof both;
    const settled: Duel = { ...free, state: "void", void_reason: "the runes were not the set page" };
    render(() => (
      <AfterNow
        game={{ ...game({ champion: "Ahri", won: true, teams }), ended_at: 1_900_000 }}
        catalog={catalog}
        online={false}
        favourites={new Map()}
        badges={[]}
        rarity={new Map()}
        duels={{ me: "me", stage: null, live: null, runes_worn: null, home: home({ active: null, last: settled }) }}
        onChange={() => {}}
        onDone={() => {}}
      />
    ));

    const stage = screen.getByRole("region", { name: "Duel against Mako" });
    expect(stage.className).toContain("void");
    expect(within(stage).getByRole("status").textContent).toBe(
      "Duel voidIt does not count: the runes were not the set page.",
    );
    expect(
      within(stage).queryByRole("list", { name: "Played to" }),
      "the game's goals are gone with the game",
    ).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
});
