import { fireEvent, render } from "@solidjs/testing-library";
import { expect, it } from "vitest";
import { GoldGraph } from "./GoldGraph";
import { kills, timeline } from "./testing/timelines";

it("draws the gold between the teams with each team's marks and reads the gold under the pointer", async () => {
  const game = timeline({
    duration: 600,
    gold_lead: [0, 300, 2_400, 2_000, 600, -1_200, -1_000, -200, 100, 400],
    kills: [...kills(120, [true, true, true]), ...kills(400, [true, false, true, false])],
    events: [{ kind: "monster", at: 300_000, monster: "DRAGON", ours: false }],
  });
  const { container, getByRole } = render(() => <GoldGraph timeline={game} />);

  const chart = getByRole("img", { name: "Gold between the teams" });
  expect([...chart.querySelectorAll("polyline, line")].map((el) => el.getAttribute("class"))).toEqual([
    "level",
    "area",
    "lead",
  ]);
  // The level line splits the paint: the player's side above it, the enemy's below.
  const paint = chart.querySelector("linearGradient");
  expect(container.querySelector("figure")?.getAttribute("style")).toContain(`url(#${paint?.id})`);
  const stops = [...(paint?.querySelectorAll("stop") ?? [])].map((s) => [
    s.getAttribute("class"),
    s.getAttribute("offset"),
  ]);
  expect(stops).toEqual([
    ["ally", "0.6150000000000001"],
    ["enemy", "0.6150000000000001"],
  ]);
  const peaks = [...container.querySelectorAll<HTMLElement>(".peak")];
  // The most each side led by is written over the minute it did.
  expect(peaks.map((p) => [p.className, p.textContent, p.style.left])).toEqual([
    ["peak ally", "2.4K", "30%"],
    ["peak enemy", "1.2K", "60%"],
  ]);
  // Each mark is a point on the line; the ones the gold moved most around are written there.
  const points = [...container.querySelectorAll<HTMLElement>(".pin")];
  expect(
    points.map((p) => [
      p.className,
      p.style.left,
      p.querySelector(".sr-only")?.textContent,
      p.querySelector(".flag")?.textContent ?? "",
    ]),
  ).toEqual([
    ["pin ours turned", "20%", "2:00 · Your team won a fight, 3 kills for none.", "Fight 3–0 +1.9K"],
    ["pin theirs turned", "50%", "5:00 · The enemy took a dragon.", "Dragon −2.3K"],
    ["pin even", "66.66666666666666%", "6:40 · A fight, 2 kills each.", ""],
  ]);
  // With the gold drawn the marks stand on its line, in no rows of their own.
  expect(container.querySelector(".gold-marks")).toBeNull();
  expect(container.querySelector(".turn"), "no part of the chart is shaded").toBeNull();

  expect([...container.querySelectorAll(".gold-times li")].map((li) => li.textContent)).toEqual(["5:00"]);

  // The pointer reads the second it is over, between the minutes, and stands on a point it comes near.
  const plotted = container.querySelector(".gold-plot") as HTMLElement;
  plotted.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 220 }) as DOMRect;
  const reading = () => container.querySelector(".reading")?.textContent;
  fireEvent.pointerMove(plotted, { clientX: 182 });
  await new Promise((done) => setTimeout(done, 0));
  expect(reading()).toBe("3:02 · Your team 2,387 gold ahead");
  expect((container.querySelector(".cursor") as HTMLElement).style.left).toBe(`${(182 / 600) * 100}%`);
  fireEvent.pointerMove(plotted, { clientX: 124 });
  await new Promise((done) => setTimeout(done, 0));
  expect(reading()).toBe("2:00 · Your team 300 gold ahead");
  fireEvent.pointerLeave(plotted);
  await new Promise((done) => setTimeout(done, 0));
  expect(container.querySelector(".cursor, .reading")).toBeNull();
});

it("has the rows of marks alone for a game known only from what it showed", () => {
  const seen = timeline({ duration: 600, gold_lead: [], kills: kills(120, [true, true, true]) });
  const { container } = render(() => <GoldGraph timeline={seen} />);
  expect(container.querySelector(".gold-lines, figcaption, .gold-plot")).toBeNull();
  expect([...container.querySelectorAll<HTMLElement>(".gold-marks li")].map((li) => li.style.left)).toEqual(["20%"]);
  expect([...container.querySelectorAll(".gold-times li")].map((li) => li.textContent)).toEqual(["5:00"]);
});

it("leaves out what a game has none of, and is not there for a game too short to draw", () => {
  const quiet = render(() => <GoldGraph timeline={timeline({ duration: 180, gold_lead: [0, 100, 200] })} />);
  expect(quiet.container.querySelector(".gold-lines")).not.toBeNull();
  expect(quiet.container.querySelectorAll(".gold-marks, .peak, .turn, .gold-times li").length).toBe(0);

  const short = render(() => <GoldGraph timeline={timeline({ gold_lead: [0] })} />);
  expect(short.container.innerHTML).toBe("");
});
