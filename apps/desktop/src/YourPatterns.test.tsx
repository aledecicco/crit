import { cleanup, render, screen, within } from "@solidjs/testing-library";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { game } from "./testing/games";
import { YourPatterns } from "./YourPatterns";

afterEach(cleanup);

const HOUR = 3_600_000;

/** Ten evening sessions of a win then three losses, a day apart, newest first. */
const sessions = Array.from({ length: 10 }, (_, d) =>
  [true, false, false, false]
    .map((won, i) =>
      game({ ended_at: new Date(2026, 0, 20 - d, 18).getTime() + ((i + 1) * HOUR) / 2, seconds: 1800, won }),
    )
    .reverse(),
).flat();
const tiles = () =>
  within(screen.getByRole("list", { name: "Your patterns" }))
    .getAllByRole("listitem")
    .map((li) => li.textContent);

test("lines up the player's patterns, what they win more in first, without the form Play reads", () => {
  render(() => <YourPatterns games={sessions} />);
  const section = within(screen.getByRole("region", { name: "Your patterns" }));

  expect(section.getAllByRole("heading").map((h) => h.textContent)).toEqual(["Your patterns"]);
  expect(tiles(), "the widest gap first, each way").toEqual([
    "First game of a session100%Better0% otherwise",
    "After a loss0%Worse50% otherwise",
    "Game 3 and later0%Worse50% otherwise",
  ]);
  expect(section.queryByText(/this session/)).toBeNull();
});

test("says nothing of what makes no difference", () => {
  // A game a day, mornings and evenings alternating, each part of the day won half the time.
  const days = Array.from({ length: 20 }, (_, d) =>
    game({ ended_at: new Date(2026, 0, 30 - d, d % 2 ? 9 : 20, 30).getTime(), seconds: 1800, won: d % 4 < 2 }),
  );
  const { container } = render(() => <YourPatterns games={days} />);

  expect(container.textContent, "no section for patterns that are none").toBe("");
});

test("opens Insights from beside the title", async () => {
  const onInsights = vi.fn();
  render(() => <YourPatterns games={sessions} onInsights={onInsights} />);
  await userEvent.setup().click(screen.getByRole("button", { name: "All insights" }));
  expect(onInsights).toHaveBeenCalledOnce();
  cleanup();

  render(() => <YourPatterns games={sessions} />);
  expect(screen.queryByRole("button", { name: "All insights" }), "nowhere to go").toBeNull();
});

test("leaves the section out until the player's games show a pattern", () => {
  const { container } = render(() => <YourPatterns games={sessions.slice(0, 8)} onInsights={() => {}} />);
  expect(container.textContent).toBe("");
  cleanup();

  render(() => <YourPatterns games={[]} />);
  expect(screen.queryByRole("region", { name: "Your patterns" })).toBeNull();
});
