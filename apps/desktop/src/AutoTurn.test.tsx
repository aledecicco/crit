import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, test } from "vitest";
import { AutoTurn } from "./AutoTurn";
import { clearToasts } from "./Toast";
import { catalog, midDraft } from "./testing/fixtures";
import { tipOf } from "./testing/tips";
import type { Armed, ChampSelect } from "./types";

afterEach(() => {
  cleanup();
  clearMocks();
  clearToasts();
});

const NOTHING: Armed = { accept: false, ban: null, pick: null, shown_ban: null, shown_pick: null };

/** The app's armed state, changed as the app changes it. `refuse` makes arming fail. */
function serve(start: Partial<Armed> = {}, refuse = false) {
  const app = { armed: { ...NOTHING, ...start }, calls: [] as unknown[] };
  mockIPC(
    (cmd, args) => {
      if (cmd === "armed") return app.armed;
      if (cmd === "arm_champion") {
        if (refuse) throw "the client is closed";
        const { kind, champion } = args as { kind: "ban" | "pick"; champion: number | null };
        app.calls.push({ kind, champion });
        app.armed = { ...app.armed, [kind]: champion };
        return app.armed;
      }
      throw new Error(`unexpected ${cmd}`);
    },
    { shouldMockEvents: true },
  );
  return app;
}

/** The mid-draft fixture with the enemy's ban on Ahri lifted: the player hovers her on their pick turn. */
const draft = (change: Partial<ChampSelect> = {}): ChampSelect => ({ ...midDraft(), enemy_bans: [999], ...change });
const show = (select: ChampSelect) => render(() => <AutoTurn select={select} catalog={catalog} />);
const toggle = (name: string) => screen.findByRole("button", { name });

describe("AutoTurn", () => {
  test("arms the champion the player shows as their pick, off until they click, and takes it off again", async () => {
    const app = serve();
    show(draft());
    const pick = await toggle("Auto-pick Ahri");
    expect(pick.getAttribute("aria-pressed")).toBe("false");
    expect(pick.textContent).toBe("Auto-pickAhriOff");
    expect(await tipOf(pick)).toBe("Locks in Ahri when your pick comes up");
    expect(screen.queryByRole("button", { name: /Auto-ban/ }), "no ban left to arm").toBeNull();

    fireEvent.click(pick);
    await waitFor(() => expect(pick.getAttribute("aria-pressed")).toBe("true"));
    expect(pick.textContent).toBe("Auto-pickAhriOn");
    fireEvent.click(pick);
    await waitFor(() => expect(pick.getAttribute("aria-pressed")).toBe("false"));
    expect(app.calls).toEqual([
      { kind: "pick", champion: 103 },
      { kind: "pick", champion: null },
    ]);
  });

  test("offers the ban Crit showed in the client before the bans start, and follows the app once it is used", async () => {
    serve({ shown_ban: 62 });
    const planning = draft({
      phase: "PLANNING",
      ally_bans: [],
      enemy_bans: [],
      allies: midDraft().allies.map((p) => ({ ...p, champion: null, pick: "none", acting: null })),
      enemies: midDraft().enemies.map((p) => ({ ...p, champion: null, pick: "none" })),
    });
    show(planning);
    const ban = await toggle("Auto-ban Wukong");
    expect(await tipOf(ban)).toBe("Bans Wukong when your ban comes up");
    expect(screen.queryByRole("button", { name: /Auto-pick/ }), "no champion shown to pick").toBeNull();

    await emit("armed", { ...NOTHING, shown_ban: 62, ban: 62 });
    await waitFor(() => expect(ban.getAttribute("aria-pressed")).toBe("true"));
    // The app locked it on the player's turn.
    await emit("armed", { ...NOTHING, shown_ban: 62 });
    await waitFor(() => expect(ban.getAttribute("aria-pressed")).toBe("false"));
  });

  test("names the ban the player hovers on their turn over the one Crit showed earlier", async () => {
    serve({ shown_ban: 62 });
    const banning = draft({
      ally_bans: [],
      enemy_bans: [],
      allies: midDraft().allies.map((p) => ({
        ...p,
        champion: null,
        pick: "none",
        acting: "ban",
        banning: p.is_me ? 103 : null,
      })),
      enemies: midDraft().enemies.map((p) => ({ ...p, champion: null, pick: "none", acting: "ban" })),
    });
    show(banning);
    expect(await toggle("Auto-ban Ahri")).toBeTruthy();
  });

  test("offers nothing that can no longer be locked", async () => {
    serve({ shown_ban: 62, shown_pick: 103 });
    // Ahri is banned, Wukong is banned and locked, and picks are under way with the player's ban unmade.
    const { container } = show(midDraft());
    await new Promise((read) => setTimeout(read, 20));
    expect(container.textContent).toBe("");
    cleanup();

    const locked = draft({ allies: midDraft().allies.map((p) => (p.is_me ? { ...p, pick: "locked" } : p)) });
    const after = show(locked);
    await new Promise((read) => setTimeout(read, 20));
    expect(after.container.textContent, "the player has locked in").toBe("");
    cleanup();

    const taken = draft({
      enemies: midDraft().enemies.map((p, i) => (i === 1 ? { ...p, champion: 103, pick: "locked" } : p)),
    });
    expect(show(taken).container.textContent, "an enemy locked her").toBe("");
    cleanup();

    expect(show(draft({ allies: midDraft().allies.map((p) => ({ ...p, is_me: false })) })).container.textContent).toBe(
      "",
    );
  });

  test("keeps showing what is armed, and says so when arming fails", async () => {
    serve({ pick: 62 }, true);
    show(draft());
    const pick = await toggle("Auto-pick Wukong");
    await waitFor(() => expect(pick.getAttribute("aria-pressed")).toBe("true"));
    fireEvent.click(pick);
    expect((await screen.findByRole("status")).textContent).toContain("Could not set auto-pick.");
  });
});
