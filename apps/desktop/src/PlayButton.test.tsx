import { cleanup, fireEvent, render, screen, waitFor, within } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { PlayButton } from "./PlayButton";
import { game } from "./testing/games";
import type { GameRecord, QueuePhase } from "./types";

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  clearMocks();
});

const HALF_HOUR = 30 * 60_000;
const evening = (day: number, results: boolean[]) =>
  results.map((won, i) =>
    game({ ended_at: new Date(2026, 0, day, 18).getTime() + (i + 1) * HALF_HOUR, seconds: 1800, won }),
  );

function serve(start: QueuePhase | null, accept = false) {
  let phase = start;
  const armed = { accept, ban: null, pick: null, shown_ban: null, shown_pick: null };
  const calls: unknown[] = [];
  mockIPC((cmd, args) => {
    if (cmd === "queue_phase") return phase;
    if (cmd === "armed") return armed;
    if (cmd === "arm_accept") {
      if (phase !== "searching") throw "not searching";
      armed.accept = (args as { on: boolean }).on;
      calls.push(armed.accept ? "auto on" : "auto off");
      return armed;
    }
    if (cmd === "play") {
      calls.push(args);
      armed.accept = false;
      phase = "searching";
      return phase;
    }
    if (cmd === "accept_match") {
      calls.push("accept");
      phase = "accepted";
      return null;
    }
    if (cmd === "decline_match") {
      calls.push("decline");
      phase = "searching";
      return null;
    }
    if (cmd === "stop_queue") {
      calls.push("stop");
      phase = "lobby";
      return null;
    }
    throw new Error(`unexpected ${cmd}`);
  });
  return calls;
}

/** A closed client, which answers once the test sets its phase. Opening it fails with `failure`, if given. */
function closedClient(failure?: string) {
  const client = { phase: null as QueuePhase | null, opened: 0 };
  mockIPC((cmd) => {
    if (cmd === "queue_phase") return client.phase;
    if (cmd === "open_league") {
      client.opened++;
      if (failure) throw failure;
      return null;
    }
    throw new Error(`unexpected ${cmd}`);
  });
  return client;
}

const button = () =>
  screen.findByRole("button", { name: /^(Play|Stop|In game|Accept|Accepted|Open League|Opening League)$/ });
const label = async () => (await button()).textContent?.trim();

describe("PlayButton", () => {
  test("queues with the chosen roles, then stops", async () => {
    const calls = serve("idle");
    render(() => <PlayButton games={[]} now={() => new Date(2026, 0, 5, 18).getTime()} pollMs={60_000} />);
    expect(await screen.findByText("Fresh")).toBeTruthy();
    expect(screen.getByText("Game 1 this session")).toBeTruthy();
    await waitFor(async () => expect((await button()).className).toBe("play-button idle fresh"));

    const first = within(screen.getByRole("group", { name: "First role" }));
    expect(first.getByRole("button", { name: "Mid" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(first.getByRole("button", { name: "Jungle" }));
    await waitFor(() =>
      expect(first.getByRole("button", { name: "Jungle" }).getAttribute("aria-pressed")).toBe("true"),
    );
    expect(first.getByRole("button", { name: "Mid" }).getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(await button());
    await waitFor(async () => expect(await label()).toBe("Stop"));
    expect((await button()).className, "the form shows only while ready to queue").toBe("play-button searching");
    expect(calls).toEqual([{ roles: ["JUNGLE", "TOP"] }]);
    expect(localStorage.getItem("crit.roles")).toBe('["JUNGLE","TOP"]');

    fireEvent.click(await button());
    await waitFor(async () => expect(await label()).toBe("Play"));
    expect(calls).toEqual([{ roles: ["JUNGLE", "TOP"] }, "stop"]);
  });

  test("offers auto-accept with each search, off until the player turns it on", async () => {
    const calls = serve("idle");
    render(() => <PlayButton games={[]} pollMs={60_000} />);
    const auto = () => screen.queryByRole("button", { name: "Auto-accept" });
    await waitFor(async () => expect(await label()).toBe("Play"));
    expect(auto(), "nothing to accept before a search").toBeNull();

    fireEvent.click(await button());
    await waitFor(() => expect(auto()).toBeTruthy());
    expect([auto()?.getAttribute("aria-pressed"), auto()?.textContent]).toEqual(["false", "Auto-acceptOff"]);
    // After the role pickers in their row, so starting a search moves nothing.
    expect(auto()?.previousElementSibling?.className).toBe("roles-pick");
    expect(auto()?.className).toBe("third stacked auto");
    // The search has its roles: the pickers are off until it is stopped.
    const first = () => screen.getByRole("group", { name: "First role" }) as HTMLFieldSetElement;
    expect(first().disabled).toBe(true);
    fireEvent.click(auto() as HTMLElement);
    await waitFor(() => expect(auto()?.getAttribute("aria-pressed")).toBe("true"));
    expect(auto()?.textContent).toBe("Auto-acceptOn");

    // Stopped and queued again: the new search starts with it off.
    fireEvent.click(await button());
    await waitFor(async () => expect(await label()).toBe("Play"));
    expect(auto()).toBeNull();
    expect(first().disabled).toBe(false);
    fireEvent.click(await button());
    await waitFor(() => expect(auto()).toBeTruthy());
    expect(auto()?.getAttribute("aria-pressed")).toBe("false");
    expect(calls).toEqual([{ roles: ["MIDDLE", "TOP"] }, "auto on", "stop", { roles: ["MIDDLE", "TOP"] }]);
  });

  test("shows auto-accept as the app has it for a search already under way, and says when it cannot be set", async () => {
    serve("searching", true);
    const { unmount } = render(() => <PlayButton games={[]} pollMs={60_000} />);
    const auto = () => screen.findByRole("button", { name: "Auto-accept" });
    await waitFor(async () => expect((await auto()).getAttribute("aria-pressed")).toBe("true"));
    fireEvent.click(await auto());
    await waitFor(async () => expect((await auto()).getAttribute("aria-pressed")).toBe("false"));
    unmount();

    // It lasts the whole search: still there, and still on, while a match found waits for its players.
    serve("ready_check", true);
    const found = render(() => <PlayButton games={[]} pollMs={60_000} />);
    await waitFor(async () => expect((await auto()).getAttribute("aria-pressed")).toBe("true"));
    found.unmount();

    mockIPC((cmd) => {
      if (cmd === "queue_phase") return "searching";
      throw "the client is closed";
    });
    render(() => <PlayButton games={[]} pollMs={60_000} />);
    fireEvent.click(await auto());
    expect((await screen.findByRole("alert")).textContent).toContain("Could not set auto-accept.");
  });

  test("starts on the player's main and second role until they pick their own", async () => {
    const played = (role: GameRecord["role"], n: number) => Array.from({ length: n }, () => game({ role }));
    serve("idle");
    const games = [...played("BOTTOM", 2), ...played("JUNGLE", 3), ...played(null, 4), ...played("MIDDLE", 1)];
    render(() => <PlayButton games={games} pollMs={60_000} />);
    const pressed = (slot: string) =>
      within(screen.getByRole("group", { name: slot }))
        .getAllByRole("button")
        .filter((b) => b.getAttribute("aria-pressed") === "true")
        .map((b) => b.getAttribute("aria-label"));
    await screen.findByRole("group", { name: "First role" });
    expect([pressed("First role"), pressed("Second role")]).toEqual([["Jungle"], ["Bot"]]);

    fireEvent.click(
      within(screen.getByRole("group", { name: "Second role" })).getByRole("button", { name: "Support" }),
    );
    await waitFor(() => expect(pressed("Second role")).toEqual(["Support"]));
    cleanup();

    // A choice made once holds over the games; one role played tops up with Mid.
    render(() => <PlayButton games={played("TOP", 5)} pollMs={60_000} />);
    expect(pressed("Second role")).toEqual(["Support"]);
    cleanup();
    localStorage.clear();
    render(() => <PlayButton games={played("TOP", 5)} pollMs={60_000} />);
    expect([pressed("First role"), pressed("Second role")]).toEqual([["Top"], ["Mid"]]);
  });

  test("trades the two roles when the second is picked first", async () => {
    serve("idle");
    render(() => <PlayButton games={[]} pollMs={60_000} />);
    const second = within(await screen.findByRole("group", { name: "Second role" }));
    fireEvent.click(second.getByRole("button", { name: "Mid" }));
    expect(localStorage.getItem("crit.roles")).toBe('["TOP","MIDDLE"]');
    const first = within(screen.getByRole("group", { name: "First role" }));
    await waitFor(() => expect(first.getByRole("button", { name: "Top" }).getAttribute("aria-pressed")).toBe("true"));
    expect(second.getByRole("button", { name: "Mid" }).getAttribute("aria-pressed")).toBe("true");
  });

  test("reads steady once the session has a game, with the game count as its own label", async () => {
    const won = evening(3, [true]);
    serve("idle");
    render(() => <PlayButton games={won} now={() => (won[0]?.ended_at ?? 0) + 60_000} pollMs={60_000} />);
    const form = await screen.findByText("Steady");
    expect(form.closest(".third")?.textContent).toBe("FormSteady");
    expect(screen.getByText("Game 2 this session").closest(".third"), "never the form's value").toBeNull();
    expect(document.querySelector(".session")?.className).toBe("session steady");
  });

  test("turns tilted, with the reason from the player's own record, on a streak that costs them", async () => {
    const games = [
      ...Array.from({ length: 10 }, (_, d) => evening(d + 1, [true, false, false, false])).flat(),
      ...evening(20, [true, false, false]),
    ];
    serve("idle");
    render(() => (
      <PlayButton games={[...games].reverse()} now={() => (games.at(-1)?.ended_at ?? 0) + 60_000} pollMs={60_000} />
    ));
    expect((await screen.findByText("Tilted")).className, "a form word, not a game count").toBe("form");
    expect(screen.getByText("Game 4 this session").className).toBe("session-game");
    expect(screen.getByText("After a loss").closest("li")?.textContent).toBe("After a loss0%50% otherwise");
    expect(screen.getByText("After a loss").closest("li")?.className).toBe("less");
    expect(document.querySelector(".session")?.className).toBe("session tilted");
    await waitFor(async () => expect((await button()).className).toBe("play-button idle tilted"));
    expect(((await button()) as HTMLButtonElement).disabled, "a warning, never a block").toBe(false);
  });

  test("is idle during a game", async () => {
    serve("playing");
    render(() => <PlayButton games={[]} pollMs={60_000} />);
    await waitFor(async () => expect(await label()).toBe("In game"));
    expect(((await button()) as HTMLButtonElement).disabled).toBe(true);
  });

  test("opens League while the client is closed, and waits for the client to answer", async () => {
    const client = closedClient();
    render(() => <PlayButton games={[]} pollMs={10} />);
    await waitFor(async () => expect(await label()).toBe("Open League"));
    const open = (await button()) as HTMLButtonElement;
    expect(open.disabled).toBe(false);
    expect(open.className, "Play's red, without the session's form").toBe("play-button closed");
    expect(open.querySelector("svg"), "no play icon").toBeNull();
    expect(screen.queryByText("Open the League client to queue."), "the button says it").toBeNull();
    expect(screen.queryByText("Form"), "no form while games may be played unseen").toBeNull();

    fireEvent.click(open);
    await waitFor(async () => expect(await label()).toBe("Opening League"));
    expect(((await button()) as HTMLButtonElement).disabled).toBe(true);
    expect(client.opened).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(await label(), "still waiting through the client's start").toBe("Opening League");

    // The client answers before it can queue.
    client.phase = "starting";
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(await label()).toBe("Opening League");
    expect(((await button()) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText("Form")).toBeNull();

    client.phase = "idle";
    await waitFor(async () => expect(await label()).toBe("Play"));
    expect(((await button()) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByText("Form")).toBeTruthy();

    client.phase = null;
    await waitFor(async () => expect(await label(), "a client closed again can be opened again").toBe("Open League"));
  });

  test("waits for a client the player opened themself for as long as it starts", async () => {
    let clock = 0;
    const client = closedClient();
    client.phase = "starting";
    render(() => <PlayButton games={[]} now={() => clock} pollMs={10} />);
    await waitFor(async () => expect(await label()).toBe("Opening League"));
    const waitingFor = (await button()) as HTMLButtonElement;
    expect([waitingFor.disabled, waitingFor.className]).toEqual([true, "play-button starting"]);
    clock = 200_000;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(await label(), "however long it takes").toBe("Opening League");
    expect(client.opened).toBe(0);
  });

  test("stops waiting for League after 90 seconds, and says when it could not open", async () => {
    let clock = 0;
    closedClient();
    render(() => <PlayButton games={[]} now={() => clock} pollMs={10} />);
    fireEvent.click(await screen.findByRole("button", { name: "Open League" }));
    await screen.findByRole("button", { name: "Opening League" });
    clock = 89_999;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(await label()).toBe("Opening League");
    clock = 90_000;
    expect(await screen.findByRole("button", { name: "Open League" })).toBeTruthy();
    expect(screen.queryByRole("alert"), "a client slow to open is no failure").toBeNull();
    cleanup();

    vi.spyOn(console, "error").mockImplementation(() => {});
    closedClient("the Riot Client was not found");
    render(() => <PlayButton games={[]} pollMs={60_000} />);
    fireEvent.click(await screen.findByRole("button", { name: "Open League" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Could not open League.");
    expect(((await button()) as HTMLButtonElement).disabled, "the player can try again").toBe(false);
    expect(await label()).toBe("Open League");
  });

  test("accepts a match found from Crit, or declines it", async () => {
    const calls = serve("ready_check");
    render(() => <PlayButton games={[]} pollMs={60_000} />);
    await waitFor(async () => expect(await label()).toBe("Accept"));
    fireEvent.click(await button());
    await waitFor(async () => expect(await label()).toBe("Accepted"));
    expect(calls).toEqual(["accept"]);
    cleanup();

    const declined = serve("ready_check");
    render(() => <PlayButton games={[]} pollMs={60_000} />);
    fireEvent.click(await screen.findByRole("button", { name: "Decline" }));
    await waitFor(async () => expect(await label()).toBe("Stop"));
    expect(declined).toEqual(["decline"]);
  });
});
