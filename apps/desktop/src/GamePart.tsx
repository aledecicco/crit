import { For, Show } from "solid-js";
import { whole, wholePercent } from "./format";
import { big } from "./MatchDetails";
import { MODE_LABEL } from "./modes";
import { ordinal, partOf } from "./part";
import type { GameRecord } from "./types";

/** From here a number is written in thousands, as the scoreboard writes damage and gold. */
const THOUSAND = 1000;

/**
 * A game without lanes looked back on: the player's kills, damage, damage taken, gold and deaths
 * as shares of their own team's, where they stood on it, and what stands out. Takes the place of
 * the lane's story and the one thing, which measure a lane. Nothing without the game's scoreboard.
 */
export function GamePart(props: { game: GameRecord; name: (slug: string) => string }) {
  const part = () => partOf(props.game, props.name);
  return (
    <Show when={part()}>
      {(p) => (
        <section class="game-part" aria-label="Your part in the game">
          <header class="help-head">
            <h4>Your part in the game</h4>
            <span class="label">{MODE_LABEL[props.game.mode ?? "rift"]} · against your own team</span>
          </header>
          <ul class="part-rows">
            <For each={p().measures}>
              {(m) => (
                <li class={{ lead: m.rank === 1 && !m.tied, deaths: m.key === "deaths" }}>
                  <span class="what">{m.label}</span>
                  <b class="value">{m.value < THOUSAND ? whole(m.value) : big(m.value)}</b>
                  <span class="bar" style={{ "--share": m.share ?? 0, "--even": 1 / m.of }}>
                    <i />
                  </span>
                  <span class="share">{m.share === null ? "" : wholePercent(m.share)}</span>
                  <span class="standing">
                    {ordinal(m.rank)} of {m.of}
                  </span>
                </li>
              )}
            </For>
          </ul>
          <Show when={p().reads.length > 0}>
            <ul class="part-reads">
              <For each={p().reads}>{(line) => <li>{line}</li>}</For>
            </ul>
          </Show>
        </section>
      )}
    </Show>
  );
}
