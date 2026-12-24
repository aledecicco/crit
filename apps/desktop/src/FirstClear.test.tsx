import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, test } from "vitest";
import { FirstClear, fastestClear } from "./FirstClear";
import { game } from "./testing/games";
import type { GameRecord } from "./types";

afterEach(() => {
  cleanup();
  clearMocks();
});

const camps = (last: number) => [70, 96, 120, 147, 174, last];
const viego = (ended_at: number, first_clear: number[]) =>
  game({ champion: "Viego", role: "JUNGLE", ended_at, first_clear });
const cells = () =>
  within(screen.getByRole("list", { name: "Camps" }))
    .getAllByRole("listitem")
    .map((li) => li.textContent);
const serve = (games: GameRecord[] | string) =>
  mockIPC((cmd) => {
    if (cmd !== "games") throw new Error(`unexpected ${cmd}`);
    if (typeof games === "string") throw games;
    return games;
  });

describe("FirstClear", () => {
  test("times each camp against the fastest clear on the champion in another game, beside the fastest of all", async () => {
    const shown = viego(3, [70.4, 96, 121.5, 147, 175, 203.2]);
    serve([
      shown,
      viego(2, camps(201)),
      viego(1, camps(209)),
      viego(0, [70, 96]),
      game({ champion: "LeeSin", first_clear: camps(190) }),
    ]);
    render(() => <FirstClear game={shown} name={(slug) => slug} />);
    const clear = screen.getByRole("region", { name: "First clear" });
    expect(await within(clear).findByText("Fastest on Viego")).toBeTruthy();
    expect(clear.querySelector(".thirds")?.textContent).toBe(
      "First clear3:23.2Fastest on Viego3:21.0Fastest of all3:10.0 LeeSin",
    );
    expect(cells()).toEqual(["11:10.4+0.4", "21:36.0", "32:01.5+1.5", "42:27.0", "52:55.0+1.0", "63:23.2+2.2"]);
  });

  test("says when the clear is the fastest on the champion or of all, and counts the camps of one that ended early", async () => {
    const best = viego(3, [69, 96, 120, 147, 174, 199.5]);
    const lee = game({ champion: "LeeSin", first_clear: camps(190) });
    serve([best, viego(2, camps(201)), lee]);
    const first = render(() => <FirstClear game={best} name={() => "Viego"} />);
    expect(await screen.findByText("Your fastest on Viego")).toBeTruthy();
    expect(screen.queryByText("Your fastest clear")).toBeNull();
    expect(cells()[0]).toBe("11:09.0−1.0");
    first.unmount();

    serve([best, viego(2, camps(201))]);
    const second = render(() => <FirstClear game={best} name={() => "Viego"} />);
    expect(await screen.findByText("Your fastest clear")).toBeTruthy();
    expect(screen.queryByText("Your fastest on Viego")).toBeNull();
    second.unmount();

    serve("no games");
    render(() => <FirstClear game={viego(4, [70, 96, 120])} name={() => "Viego"} />);
    expect(screen.getByRole("region", { name: "First clear" }).querySelector(".thirds")?.textContent).toBe(
      "First clear2:00.0 3 of 6 camps",
    );
    expect(cells()).toEqual(["11:10.0", "21:36.0", "32:00.0"]);
  });

  test("shows nothing off the jungle", () => {
    render(() => <FirstClear game={game()} name={(slug) => slug} />);
    expect(screen.queryByRole("region")).toBeNull();
    expect(fastestClear([game()], "Ahri")).toBeNull();
  });
});
