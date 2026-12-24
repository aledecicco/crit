import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { afterEach, describe, expect, test } from "vitest";
import { PacePanel } from "./PacePanel";
import type { LengthStats } from "./types";

afterEach(cleanup);

/** Ahri mid loses short games and wins long ones; too few games ran past 35:00 to say. */
const lengths: LengthStats = {
  champion: 103,
  role: "MIDDLE",
  games: [400, 1000, 1200, 800, 60],
  wins: [180, 490, 612, 440, 45],
};

describe("PacePanel", () => {
  test("shows the champion's win rate by game length, leaving out a length with too few games", () => {
    render(() => <PacePanel lane="MIDDLE" lengths={lengths} />);
    expect(screen.getByRole("heading", { name: "Win rate by game length · Mid" })).toBeTruthy();
    const thirds = within(screen.getByRole("region", { name: "Win rate by game length" }))
      .getAllByRole("listitem")
      .map((li) => [...li.children].map((block) => block.textContent));
    expect(thirds).toEqual([
      ["Before 20:00", "45.0%"],
      ["20:00 to 25:00", "49.0%"],
      ["25:00 to 30:00", "51.0%"],
      ["30:00 to 35:00", "55.0%"],
    ]);
  });

  test("shows nothing when no length has the games to say", () => {
    render(() => <PacePanel lane="MIDDLE" />);
    expect(screen.queryByRole("region")).toBeNull();
  });
});
