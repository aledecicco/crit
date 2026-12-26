import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, describe, expect, test, vi } from "vitest";
import { catalog, snapshot } from "./testing/fixtures";
import { game } from "./testing/games";
import type { GameRecord } from "./types";
import { YourChampions } from "./YourChampions";

afterEach(cleanup);

/** Two days after the last game of `played`. */
const NOW = 2 * 86_400_000 + 60_000;

/** Games on a champion, oldest first, won and lost in turn. */
const played = (champion: string, count: number, role: GameRecord["role"] = "MIDDLE", won?: boolean) =>
  Array.from({ length: count }, (_, i) => game({ champion, role, ended_at: i, won: won ?? i % 2 === 0 }));

const lux = {
  id: 99,
  slug: "Lux",
  name: "Lux",
  title: "",
  tags: ["Mage"],
  ratings: { attack: 2, magic: 9, defense: 2 },
};

describe("YourChampions", () => {
  test("draws how each champion's win rate moved, and opens a champion from its card", async () => {
    const games = [...played("Ahri", 30), ...played("MonkeyKing", 40, "TOP"), ...played("Lux", 3)].reverse();
    const onOpen = vi.fn();
    render(() => (
      <YourChampions
        games={games}
        catalog={{ ...catalog, champions: [...catalog.champions, lux] }}
        snapshot={snapshot}
        now={NOW}
        onOpen={onOpen}
      />
    ));
    // The same cards as Home's; a champion with too few games has no line yet.
    const cards = [...document.querySelectorAll(".pool-card")];
    expect(cards.map((card) => card.textContent)).toEqual([
      "Wukong40 games50.0%",
      "Ahri30 games50.0%",
      "Lux3 games66.7%",
    ]);
    (cards[0] as HTMLElement).click();
    expect(onOpen).toHaveBeenCalledWith("MonkeyKing");
    expect(document.querySelectorAll(".sparkline polyline")).toHaveLength(2);
    expect(document.querySelectorAll(".sparkline .half")).toHaveLength(2);

    // The pointer reads the win rate at a game and how long ago that game ended.
    const line = document.querySelector(".sparkline") as SVGSVGElement;
    line.getBoundingClientRect = () => ({ left: 0, width: 100 }) as DOMRect;
    fireEvent.pointerEnter(line, { clientX: 100 });
    await new Promise((shown) => setTimeout(shown, 200));
    flush();
    expect(screen.getByRole("tooltip").textContent).toBe("50% · 2 d ago");
    fireEvent.pointerLeave(line);
    expect(
      screen.queryByRole("heading", { name: "Your Top pool" }),
      "a one-champion pool is nothing to say",
    ).toBeNull();
  });

  test("leaves the pool out when it has no gap", () => {
    const games = [
      ...played("Ahri", 12, "UTILITY"),
      ...played("MonkeyKing", 4, "UTILITY"),
      ...played("Lux", 4, "UTILITY"),
    ];
    const wide = { ...catalog, champions: [...catalog.champions, lux] };
    render(() => <YourChampions games={games} catalog={wide} snapshot={{ ...snapshot, bans: [] }} now={NOW} />);
    expect(document.querySelector(".pool-doctor")).toBeNull();
  });

  test("names a champion that fits the pool, from the patch's numbers", () => {
    const games = [...played("Ahri", 14), ...played("Lux", 12, "MIDDLE", true)].reverse();
    const wide = {
      ...catalog,
      champions: [
        ...catalog.champions,
        lux,
        {
          id: 238,
          slug: "Zed",
          name: "Zed",
          title: "",
          tags: ["Mage", "Assassin"],
          ratings: { attack: 9, magic: 1, defense: 2 },
        },
      ],
    };
    const rows = [...snapshot.rows, { champion: 238, role: "MIDDLE" as const, games: 5_000, wins: 2_600 }];
    const { unmount } = render(() => (
      <YourChampions games={games} catalog={wide} snapshot={{ ...snapshot, bans: [], rows }} now={NOW} />
    ));
    expect(screen.queryByText("Zed")).toBeNull();
    unmount();

    render(() => (
      <YourChampions games={games} catalog={wide} snapshot={{ ...snapshot, bans: [], rows }} now={NOW} online />
    ));
    expect(screen.getByText(/All your Mid champions deal mostly magic damage/)).toBeTruthy();
    expect(screen.getByText("Zed").closest("li")?.textContent).toBe(
      "ZedA mage like Ahri, deals physical damage, and wins 52.0% as Mid this patch.",
    );
  });
});
