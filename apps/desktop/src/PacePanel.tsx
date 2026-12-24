import { For, Show } from "solid-js";
import { percent } from "./format";
import { LENGTH_EDGES, MIN_LENGTH_GAMES, phaseLabel } from "./lengths";
import { ROLE_LABEL } from "./tier";
import type { LengthStats, Role } from "./types";

/** The champion's win rate in games of each length, for the lengths with enough games to say. */
function byLength(lengths: LengthStats | undefined) {
  const edges = [0, ...LENGTH_EDGES];
  return edges.flatMap((from, i) => {
    const games = lengths?.games[i] ?? 0;
    if (games < MIN_LENGTH_GAMES) return [];
    return [{ label: phaseLabel({ from, to: edges[i + 1] ?? null }), rate: (lengths?.wins[i] ?? 0) / games }];
  });
}

/** How the champion's win rate in this role moves with the game's length: left out when no length has the games to say. */
export function PacePanel(props: { lane: Role; lengths?: LengthStats }) {
  const wins = () => byLength(props.lengths);
  return (
    <Show when={wins().length > 0}>
      <section class="pace-panel" aria-label="Win rate by game length">
        <h3>Win rate by game length · {ROLE_LABEL[props.lane]}</h3>
        <ul class="thirds">
          <For each={wins()}>
            {(length) => (
              <li class="third">
                <b>{length.label}</b>
                <span class={length.rate >= 0.5 ? "good" : "bad"}>{percent(length.rate)}</span>
              </li>
            )}
          </For>
        </ul>
      </section>
    </Show>
  );
}
