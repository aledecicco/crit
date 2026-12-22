import { createMemo, For, Show } from "solid-js";
import { Icon } from "./icons";
import { patterns } from "./tilt";
import type { GameRecord } from "./types";
import { VerdictTile } from "./VerdictTile";
import type { Verdict } from "./verdict";

/** The order the patterns stand in: what the player wins more in, then less, then no differently. */
const ORDER: Verdict[] = ["better", "worse", "same"];

/**
 * How the player does in the situations tilt guard watches and at each time of day, one row of
 * verdicts from what they win more in to what makes no difference, with the way to Insights beside
 * the title. Nothing until their games show a pattern.
 */
export function YourPatterns(props: { games: GameRecord[]; onInsights?: () => void }) {
  const found = createMemo(() => {
    const all = patterns(props.games);
    return ORDER.flatMap((verdict) => all.filter((p) => p.verdict === verdict));
  });
  return (
    <Show when={found().length > 0}>
      <section class="your-patterns" aria-label="Your patterns">
        <header>
          <h3>Your patterns</h3>
          <Show when={props.onInsights}>
            {(open) => (
              <button type="button" class="link" onClick={() => open()()}>
                All insights <Icon name="right" />
              </button>
            )}
          </Show>
        </header>
        <ul class="verdicts" aria-label="Your patterns">
          <For each={found()}>
            {(p) => (
              <VerdictTile label={p.label} rate={p.rate} other={p.other} against={p.against} verdict={p.verdict} />
            )}
          </For>
        </ul>
      </section>
    </Show>
  );
}
