import type { Spike } from "./types";

/** How many spikes the widget's window has room for (`Widget::height` in overlay.rs). */
export const SPIKES_SHOWN = 2;
/** How long a spike holds its place while others wait for one, in milliseconds. */
export const SPIKE_TURN_MS = 6000;

/**
 * A spike in the queue; `since` is when it took a place in the widget, null while it waits, and
 * `seen` whether it has had a place before.
 */
export interface Queued {
  key: string;
  spike: Spike;
  since: number | null;
  seen: boolean;
}

export const spikeKey = (spike: Spike) =>
  `${spike.champion} ${spike.kind === "item" ? spike.item.id : `level ${spike.level}`}`;

/**
 * The queue after the game told its standing spikes again at `now`. The first `SPIKES_SHOWN` are in
 * the widget. A new spike joins at the back, and while any wait, a shown one that has had its turn
 * goes to the back. No spike is lost: one that stops standing before it was shown keeps its place
 * in the queue and still gets a whole turn; one that was shown leaves once its turn is over.
 */
export function advance(queue: Queued[], standing: Spike[], now: number): Queued[] {
  const told = new Map(standing.map((spike) => [spikeKey(spike), spike]));
  const next: Queued[] = queue.flatMap((q) => {
    const spike = told.get(q.key);
    if (spike) return [{ ...q, spike }];
    const owed = q.since === null ? !q.seen : now - q.since < SPIKE_TURN_MS;
    return owed ? [q] : [];
  });
  for (const [key, spike] of told)
    if (!next.some((q) => q.key === key)) next.push({ key, spike, since: null, seen: false });
  for (let waiting = next.length - SPIKES_SHOWN, moved = 0; moved < Math.min(waiting, SPIKES_SHOWN); moved++) {
    const done = next.findIndex((q, i) => i < SPIKES_SHOWN && q.since !== null && now - q.since >= SPIKE_TURN_MS);
    if (done < 0) break;
    const [q] = next.splice(done, 1) as [Queued];
    next.push({ ...q, since: null });
  }
  return next.map((q, i) => (i < SPIKES_SHOWN && q.since === null ? { ...q, since: now, seen: true } : q));
}

/** The spikes in the widget now. */
export const shownSpikes = (queue: Queued[]) => queue.slice(0, SPIKES_SHOWN).map((q) => q.spike);
