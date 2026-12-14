/**
 * The overlay's widgets, each a window of its own over the game (`overlay-pace`, `overlay-lane`,
 * `overlay-jungle`, `overlay-build`, `overlay-death`, `overlay-spikes`), so the player puts each
 * where they look for it. Each always shows the same kind of thing, in the same rows.
 */
export const WIDGETS = {
  pace: "Your numbers",
  lane: "Lane",
  jungle: "Jungle",
  build: "Build",
  death: "Death recap",
  spikes: "Power spikes",
} as const;
export type Widget = keyof typeof WIDGETS;
