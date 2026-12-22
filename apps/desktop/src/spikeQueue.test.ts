import { expect, test } from "vitest";
import { advance, type Queued, SPIKE_TURN_MS, shownSpikes } from "./spikeQueue";
import type { Spike } from "./types";

const ult = (champion: string, level = 6): Spike => ({ kind: "ultimate", champion, level, early: null, ahead: false });
const names = (queue: Queued[]) => shownSpikes(queue).map((s) => s.champion);

test("two spikes stand as long as the game tells them, with nobody waiting", () => {
  const standing = [ult("Diana"), ult("Lee Sin")];
  let queue = advance([], standing, 0);
  queue = advance(queue, standing, SPIKE_TURN_MS * 5);
  expect(names(queue)).toEqual(["Diana", "Lee Sin"]);
  expect(names(advance(queue, [ult("Lee Sin")], SPIKE_TURN_MS * 5 + 1000))).toEqual(["Lee Sin"]);
  expect(advance(queue, [], SPIKE_TURN_MS * 6)).toEqual([]);
});

test("more than fit wait their turn, and every standing spike is shown in turn", () => {
  const standing = [ult("Diana"), ult("Lee Sin"), ult("Jinx"), ult("Zed"), ult("Lulu")];
  let queue = advance([], standing, 0);
  expect(names(queue)).toEqual(["Diana", "Lee Sin"]);
  queue = advance(queue, standing, SPIKE_TURN_MS - 1000);
  expect(names(queue), "a turn is not cut short").toEqual(["Diana", "Lee Sin"]);
  queue = advance(queue, standing, SPIKE_TURN_MS);
  expect(names(queue)).toEqual(["Jinx", "Zed"]);
  queue = advance(queue, standing, SPIKE_TURN_MS * 2);
  expect(names(queue)).toEqual(["Lulu", "Diana"]);
  queue = advance(queue, standing, SPIKE_TURN_MS * 3);
  expect(names(queue)).toEqual(["Lee Sin", "Jinx"]);
});

test("one waiting takes the place of the one shown longest, and a spike that came late joins the back", () => {
  let queue = advance([], [ult("Diana")], 0);
  queue = advance(queue, [ult("Diana"), ult("Lee Sin")], 4000);
  queue = advance(queue, [ult("Diana"), ult("Lee Sin"), ult("Jinx")], 5000);
  expect(names(queue)).toEqual(["Diana", "Lee Sin"]);
  queue = advance(queue, [ult("Diana"), ult("Lee Sin"), ult("Jinx")], SPIKE_TURN_MS);
  expect(names(queue)).toEqual(["Lee Sin", "Jinx"]);
});

test("no spike is lost: one that stops standing while it waits is still shown, for a whole turn", () => {
  const all = [ult("Diana"), ult("Lee Sin"), ult("Jinx"), ult("Zed")];
  let queue = advance([], all, 0);
  // Jinx's and Zed's stop standing before their turn comes.
  queue = advance(queue, [ult("Diana"), ult("Lee Sin")], 3000);
  expect(names(queue)).toEqual(["Diana", "Lee Sin"]);
  queue = advance(queue, [ult("Diana"), ult("Lee Sin")], SPIKE_TURN_MS);
  expect(names(queue)).toEqual(["Jinx", "Zed"]);
  queue = advance(queue, [ult("Diana"), ult("Lee Sin")], SPIKE_TURN_MS * 2 - 1000);
  expect(names(queue), "their whole turn").toEqual(["Jinx", "Zed"]);
  queue = advance(queue, [ult("Diana"), ult("Lee Sin")], SPIKE_TURN_MS * 2);
  expect(names(queue), "then the ones that still stand").toEqual(["Diana", "Lee Sin"]);
  // One that stops standing after a turn of its own does not come back.
  queue = advance(queue, [ult("Lee Sin")], SPIKE_TURN_MS * 3);
  expect(names(queue)).toEqual(["Lee Sin"]);
});

test("a spike told again keeps its place and takes what the game says of it now", () => {
  const queue = advance(advance([], [ult("Diana", 6)], 0), [ult("Diana", 6)], 1000);
  expect(queue).toEqual([{ key: "Diana level 6", spike: ult("Diana", 6), since: 0, seen: true }]);
});
