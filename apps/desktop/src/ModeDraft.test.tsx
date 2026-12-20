import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, test } from "vitest";
import { benchOrder, MIN_MODE_GAMES, ModeDraft, rated, teamRate } from "./ModeDraft";
import { midDraft } from "./testing/fixtures";
import type { Catalog, ChampionSummary, ModeStats } from "./types";

afterEach(() => {
  cleanup();
  clearMocks();
});

const mage = (id: number, name: string): ChampionSummary => ({
  id,
  slug: name,
  name,
  title: "",
  tags: ["Mage"],
  ratings: { attack: 2, magic: 8, defense: 3 },
});
const champions = [mage(1, "Annie"), mage(2, "Brand"), mage(3, "Lux"), mage(4, "Ziggs"), mage(5, "Sona")];
const catalog: Catalog = { version: "16.23.1", patch: "16.23", champions };
const stats: ModeStats = {
  patch: "16.23",
  mode: "aram",
  total_matches: 5000,
  rows: [
    { champion: 1, games: 1000, wins: 500 },
    { champion: 2, games: 1000, wins: 540 },
    { champion: 3, games: 1000, wins: 520 },
    { champion: 4, games: 1000, wins: 560 },
    { champion: 5, games: MIN_MODE_GAMES - 1, wins: 40 },
  ],
};

describe("a champion in a mode without roles", () => {
  const [annie, brand, lux, ziggs, sona] = champions.map((c) => rated(c, stats));

  test("has a win rate once enough games stand behind it", () => {
    expect(annie).toMatchObject({ rate: 0.5, games: 1000 });
    expect(sona, "49 games say too little").toMatchObject({ rate: null, games: MIN_MODE_GAMES - 1 });
    expect(rated(mage(9, "Nobody"), stats)).toMatchObject({ rate: null, games: 0 });
  });

  test("ranks the bench best first, the ones without numbers last", () => {
    const order = benchOrder([sona, annie, ziggs, brand].flatMap((r) => r ?? []));
    expect(order.map((r) => r.champion.name)).toEqual(["Ziggs", "Brand", "Annie", "Sona"]);
  });

  test("averages a team once three of its champions have numbers", () => {
    const of = (...team: (typeof annie)[]) => teamRate(team.flatMap((r) => r ?? []));
    expect(of(annie, brand, sona)).toBeNull();
    expect(of(annie, brand, lux, sona)).toBeCloseTo(0.52);
  });
});

describe("ModeDraft", () => {
  const select = () => {
    const base = midDraft();
    const held = [1, 2, 3, 5, null];
    return {
      ...base,
      queue_id: 450,
      mode: "aram" as const,
      bench: [4, 5],
      allies: base.allies.map((p, i) => ({ ...p, position: null, champion: held[i] ?? null })),
      enemies: base.enemies.map((p, i) => ({ ...p, champion: [2, 3, 4][i] ?? null })),
      ally_bans: [],
      enemy_bans: [],
    };
  };
  const serve = () => mockIPC((cmd) => (cmd === "mode_stats" ? stats : Promise.reject(new Error(cmd))));

  test("leads with the champion held and the bench, the better ones called out", async () => {
    serve();
    render(() => <ModeDraft select={select()} catalog={catalog} part="bench" onOpen={() => {}} />);

    const own = await screen.findByRole("region", { name: "Your champion in ARAM" });
    expect(own.textContent).toContain("Annie in ARAM50.0%");
    const bench = within(screen.getByRole("region", { name: "Bench" })).getAllByRole("listitem");
    expect(bench.map((li) => li.querySelector(".name")?.textContent)).toEqual(["Ziggs", "Sona"]);
    expect(bench[0]?.textContent).toContain("Wins more than Annie");
    expect(bench[0]?.textContent).toContain("56.0%");
    expect(bench[1]?.textContent).toContain("Too few games this patch");
    expect(screen.queryByRole("region", { name: "How the teams stand" }), "the teams follow the build").toBeNull();
  });

  test("then says how both teams stand in the mode, and the team's shape", async () => {
    serve();
    render(() => <ModeDraft select={select()} catalog={catalog} part="teams" onOpen={() => {}} />);

    const teams = await screen.findByRole("region", { name: "How the teams stand" });
    expect([...teams.querySelectorAll(".third")].map((t) => t.textContent)).toEqual([
      "Your team52.0%",
      "Their team54.0%",
    ]);
    expect(within(screen.getByRole("list", { name: "Team shapes" })).getAllByRole("listitem").length).toBeGreaterThan(
      0,
    );
    expect(screen.queryByRole("region", { name: "Bench" })).toBeNull();
  });

  test("says when the champion held has too few games to rate", async () => {
    serve();
    const thin = { ...select(), allies: select().allies.map((p) => ({ ...p, champion: p.is_me ? 5 : p.champion })) };
    render(() => <ModeDraft select={thin} catalog={catalog} part="bench" onOpen={() => {}} />);
    expect(await screen.findByText("Too few ARAM games on Sona this patch to rate it.")).toBeTruthy();
  });

  test("Arena and the special modes are never asked for numbers: the bench stands as it is", async () => {
    const asked: string[] = [];
    mockIPC((cmd) => {
      asked.push(cmd);
      return stats;
    });
    const arena = { ...select(), mode: "arena" as const };
    render(() => <ModeDraft select={arena} catalog={catalog} part="bench" onOpen={() => {}} />);

    const bench = within(await screen.findByRole("region", { name: "Bench" })).getAllByRole("listitem");
    expect(screen.queryByText(/Riot|numbers/), "nothing is said of numbers Arena never has").toBeNull();
    expect(bench.map((li) => li.textContent)).toEqual(["Ziggs", "Sona"]);
    expect(screen.queryByText(/Best in/)).toBeNull();
    expect(screen.queryByText(/Too few/)).toBeNull();
    expect(screen.queryByRole("region", { name: "Your champion in Arena" })).toBeNull();
    cleanup();

    render(() => (
      <ModeDraft select={{ ...select(), mode: "other" }} catalog={catalog} part="bench" onOpen={() => {}} />
    ));
    await screen.findByRole("region", { name: "Bench" });
    expect(screen.queryByText(/numbers/)).toBeNull();
    cleanup();

    render(() => <ModeDraft select={arena} catalog={catalog} part="teams" onOpen={() => {}} />);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByRole("region", { name: "How the teams stand" }), "no rate, no standing").toBeNull();
    expect(screen.getByRole("list", { name: "Team shapes" })).toBeTruthy();
    expect(asked, "nothing is asked for a mode without numbers").toEqual([]);
  });

  test("shows nothing when the mode's numbers cannot be had", async () => {
    mockIPC(() => Promise.reject(new Error("offline")));
    const { container } = render(() => (
      <ModeDraft select={select()} catalog={catalog} part="bench" onOpen={() => {}} />
    ));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(container.textContent).toBe("");
  });
});
