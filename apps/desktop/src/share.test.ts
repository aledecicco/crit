import { expect, test } from "vitest";
import { share } from "./share";

test("the same state again is the state it was", () => {
  const before = { phase: "PICK", allies: [{ cell: 0, champion: 64 }], bans: [1, 2] };
  expect(share(before, structuredClone(before))).toBe(before);
});

test("keeps the parts that did not change, and takes the ones that did", () => {
  const before = {
    allies: [
      { cell: 0, champion: 64 },
      { cell: 1, champion: null as number | null },
    ],
    bans: [1, 2],
  };
  const after = {
    allies: [
      { cell: 0, champion: 64 },
      { cell: 1, champion: 103 },
    ],
    bans: [1, 2],
  };
  const kept = share(before, after);
  expect(kept).toEqual(after);
  expect(kept).not.toBe(before);
  expect(kept.allies[0]).toBe(before.allies[0]);
  expect(kept.allies[1]).not.toBe(before.allies[1]);
  expect(kept.bans).toBe(before.bans);
});

test("a list that grew or shrank, a part that came or went, and nothing at all are taken as they are", () => {
  expect(share([1, 2], [1, 2, 3])).toEqual([1, 2, 3]);
  expect(share([1, 2, 3], [1, 2])).toEqual([1, 2]);
  expect(share<Record<string, number>>({ a: 1, b: 2 }, { a: 1 })).toEqual({ a: 1 });
  expect(share<Record<string, number | undefined>>({ a: 1 }, { a: 1, b: undefined })).toEqual({ a: 1, b: undefined });
  expect(share<{ a: number } | null>({ a: 1 }, null)).toBeNull();
  expect(share<{ a: number } | null>(null, { a: 1 })).toEqual({ a: 1 });
  expect(share<unknown>([1], { 0: 1 })).toEqual({ 0: 1 });
});
