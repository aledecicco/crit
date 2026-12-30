import { createMemo, For, Show } from "solid-js";
import { championArt } from "./api";
import { championName } from "./catalog";
import { curves, type Evolution, points, stepText } from "./curves";
import { percent, plural } from "./format";
import { LineChart } from "./LineChart";
import { favouriteSkins, ownSkin } from "./skins";
import type { Catalog, GameRecord } from "./types";

/**
 * How the player's win rate on a champion moved over time, against half, as a small line. Needs two
 * steps. The pointer reads the win rate and record a day or week ended on.
 */
function Sparkline(props: { line: Evolution; now: number }) {
  return (
    <LineChart
      class="sparkline"
      width={100}
      height={30}
      stretch
      pad={3}
      lines={[{ points: points(props.line) }]}
      rules={[{ class: "half", y: 0.5 }]}
      says={(i) => stepText(props.line, i, props.now) ?? ""}
    />
  );
}

/**
 * The player's champions as art cards, most played first, the same on Home and their profile: the
 * name over the games played, the win rate beside them, in the skin they wear most, then how that
 * win rate moved over time. A card opens the champion.
 */
export function ChampionCards(props: {
  games: GameRecord[];
  catalog: Catalog;
  now: number;
  /** The most cards to show; all of them without it. */
  limit?: number;
  onOpen?: (slug: string) => void;
}) {
  const champions = createMemo(() => curves(props.games).slice(0, props.limit));
  const favourites = createMemo(() => favouriteSkins(props.games));
  return (
    <ul class="pool-cards">
      <For each={champions()} keyed={(c) => c.champion}>
        {(c) => (
          <li>
            <button type="button" class="pool-card" onClick={() => props.onOpen?.(c().champion)}>
              <img src={championArt("centered", c().champion, ownSkin(favourites(), c().champion))} alt="" />
              <span class="pool-name">{championName(props.catalog, c().champion)}</span>
              <span class="pool-games">{plural(c().games, "game")}</span>
              <span class={["pool-rate", c().wins / c().games >= 0.5 ? "good" : "bad"]}>
                {percent(c().wins / c().games)}
              </span>
              <Show when={c().line.steps.length > 1}>
                <Sparkline line={c().line} now={props.now} />
              </Show>
            </button>
          </li>
        )}
      </For>
    </ul>
  );
}
