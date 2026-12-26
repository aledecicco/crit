import { createMemo, For, Show } from "solid-js";
import { championArt } from "./api";
import { championName } from "./catalog";
import { curves, rateText } from "./curves";
import { percent } from "./format";
import { LineChart } from "./LineChart";
import { ago } from "./profile";
import { favouriteSkins, ownSkin } from "./skins";
import type { Catalog, GameRecord } from "./types";

/**
 * The player's win rate on a champion as their games on it went by, against half, as a small line.
 * Needs two values. The pointer reads the rate at a game and how long ago that game ended.
 */
function Sparkline(props: { rates: number[]; ats: number[]; now: number }) {
  return (
    <LineChart
      class="sparkline"
      width={100}
      height={30}
      stretch
      pad={3}
      lines={[{ points: props.rates.map((rate, i) => [i, rate] as const) }]}
      rules={[{ class: "half", y: 0.5 }]}
      says={(i) => `${rateText(props.rates[i] ?? 0)} · ${ago(props.ats[i] ?? props.now, props.now)}`}
    />
  );
}

/**
 * The player's champions as art cards, most played first, the same on Home and their profile: the
 * name over the games played, the win rate beside them, in the skin they wear most, then how that
 * win rate moved as they played it. A card opens the champion.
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
              <span class="pool-games">{c().games} games</span>
              <span class={["pool-rate", c().wins / c().games >= 0.5 ? "good" : "bad"]}>
                {percent(c().wins / c().games)}
              </span>
              <Show when={c().rates.length > 1}>
                <Sparkline rates={c().rates} ats={c().ats} now={props.now} />
              </Show>
            </button>
          </li>
        )}
      </For>
    </ul>
  );
}
