import { render, waitFor } from "@solidjs/testing-library";
import { mockIPC } from "@tauri-apps/api/mocks";
import { describe, expect, it } from "vitest";
import { GameStory } from "./GameStory";
import { game } from "./testing/games";
import { events, kills, minute, own } from "./testing/timelines";
import type { Timelines } from "./types";

const record = game({ ended_at: 5_000, champion: "Ahri", opponent: "Zed", game_id: 7 });
const lead = Array.from({ length: 30 }, (_, i) => (i + 1 >= 22 ? -900 : i + 1 >= 8 ? 2_400 : 300));
const told = own(5_000, {
  win: false,
  gold_lead: lead,
  me: Array.from({ length: 30 }, (_, i) => minute((i + 1) * 7, (i + 1) * 400)),
  opponent: Array.from({ length: 30 }, (_, i) => minute((i + 1) * 7, (i + 1) * 358)),
  events: [
    ...events("kill", 7, 2),
    ...events("death", 21),
    { kind: "monster", at: 21.5 * 60_000, monster: "BARON_NASHOR", ours: false },
  ],
  kills: [...kills(7 * 60, [true, true, true]), ...kills(21 * 60, [false, true, false, false])],
});
const answer = (timelines: Timelines) =>
  mockIPC((cmd) => {
    if (cmd === "timelines") return timelines;
    throw new Error(`unexpected ${cmd}`);
  });
const name = (slug: string) => slug;

describe("GameStory", () => {
  it("tells the game in a sentence, the lane, and each turning point with what happened", async () => {
    answer({ available: true, games: [told], missing: 0 });
    const { getByRole } = render(() => <GameStory game={record} name={name} online />);
    const section = await waitFor(() => getByRole("region", { name: "How the game went" }));
    expect(section.querySelector(".story-summary")?.textContent).toBe("You lost from 2,400 gold ahead at 8:00.");
    const score = [...section.querySelectorAll(".story-score > div")].map((div) => div.textContent);
    expect(score[0]?.trim()).toBe("Fights1–1You were in 0 of 2");
    expect(section.querySelector(".story-lane")?.textContent).toBe(
      "10:00Lane against Zed420 gold ahead, same CS, same level",
    );
    // The game's moments are the review's one timeline: the story lists none of its own.
    expect(section.querySelector("ol:not(.gold-times)")).toBeNull();
    expect([...section.querySelectorAll(".pin.turned .flag")].map((pin) => pin.textContent)).toEqual([
      "Fight 3–0 · Double kill +2.1K",
      "Fight 3–1 · Baron −3.3K",
    ]);
    expect(section.querySelector(".story-usual")).toBeNull();
    // The gold between the teams stands over the moments, its turning points shaded and Baron marked.
    const graph = section.querySelector(".story-score + .gold-graph") as HTMLElement;
    expect(graph.querySelectorAll(".turn").length).toBe(0);
    expect([...graph.querySelectorAll(".pin .sr-only")].map((row) => row.textContent)).toEqual([
      "7:00 · Your team won a fight, 3 kills for none. You got a double kill.",
      "21:00 · The enemy won a fight, 3 kills for 1, and took Baron.",
    ]);
  });

  it("tells the fights and objectives the game showed when Riot's record of it is not there", async () => {
    const calls: unknown[] = [];
    mockIPC((cmd, args) => {
      if (cmd === "timelines") return { available: true, games: [], missing: 1 };
      if (cmd === "watch_moment") {
        calls.push(args);
        return "watching";
      }
      throw new Error(`unexpected ${cmd}`);
    });
    const seen = {
      ...record,
      seconds: 1800,
      team_kills: [
        ...kills(600, [true, true, true], { mine: true }),
        ...kills(900, [false, false, false]),
        ...kills(1200, [true, false, true, false]),
      ],
      feed: [{ kind: "objective" as const, at: 630, objective: "baron" as const, ours: true, stolen: true, count: 1 }],
    };
    const { getByRole } = render(() => <GameStory game={seen} name={name} online />);
    const section = await waitFor(() => getByRole("region", { name: "How the game went" }));
    expect(section.querySelector(".story-score .fights")?.textContent?.trim()).toBe("Fights1–1You were in 1 of 3");
    expect([...section.querySelectorAll(".story-score .pips i")].map((pip) => pip.className)).toHaveLength(3);
    // No gold without Riot's record: the marks stand alone over the game's length.
    expect(section.querySelector(".gold-lines, .gold-graph figcaption")).toBeNull();
    expect([...section.querySelectorAll(".gold-marks li")].map((li) => li.textContent)).toEqual([
      "10:00 · Your team won a fight, 3 kills for none, and stole Baron.",
      "20:00 · A fight, 2 kills each.",
      "15:00 · The enemy won a fight, 3 kills for none.",
    ]);
  });

  it("marks in Riot's record the steal Crit saw in the game", async () => {
    answer({ available: true, games: [told], missing: 0 });
    const seen = {
      ...record,
      feed: [
        { kind: "objective" as const, at: 1291, objective: "baron" as const, ours: false, stolen: true, count: 1 },
      ],
    };
    const { getByRole } = render(() => <GameStory game={seen} name={name} online />);
    const section = await waitFor(() => getByRole("region", { name: "How the game went" }));
    expect(section.querySelectorAll(".pin .sr-only")[1]?.textContent).toBe(
      "21:00 · The enemy won a fight, 3 kills for 1, and stole Baron.",
    );
  });

  it("is absent for a game Riot's record does not hold that was recorded before Crit kept its kills", async () => {
    answer({ available: true, games: [own(1)], missing: 1 });
    const { queryByRole } = render(() => (
      <>
        <GameStory game={record} name={name} online />
      </>
    ));
    await Promise.resolve();
    expect(queryByRole("region", { name: "How the game went" })).toBeNull();
  });

  it("draws the gold of any recorded game from what it showed when there is no record to ask", async () => {
    const seen = { ...record, seconds: 1800, won: true, team_kills: kills(600, [true, true, true], { mine: true }) };
    const drawn = render(() => <GameStory game={seen} name={name} />);
    const section = await waitFor(() => drawn.getByRole("region", { name: "How the game went" }));
    expect(section.querySelector(".gold-graph .gold-lines")).not.toBeNull();
    expect(section.querySelector(".gold-graph figcaption")).not.toBeNull();
    drawn.unmount();
    const old = render(() => <GameStory game={{ ...record, seconds: 1800 }} name={name} />);
    const before = await waitFor(() => old.getByRole("region", { name: "How the game went" }));
    expect(before.querySelector(".gold-graph .gold-lines")).not.toBeNull();
  });
});
