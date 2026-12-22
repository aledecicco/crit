import { createMemo, For, Show } from "solid-js";
import { championArt } from "./api";
import { championName } from "./catalog";
import { curves, type Progress, WINDOW } from "./curves";
import { percent, whole } from "./format";
import { LineChart } from "./LineChart";
import { favouriteSkins, ownSkin } from "./skins";
import type { Catalog, GameRecord } from "./types";

/** Where a champion's curve stands; nothing before it has one. */
function progressText(p: Progress): string | null {
  switch (p.kind) {
    case "clicked":
      return `Clicked around game ${p.at}`;
    case "climbing":
      return "Still climbing";
    case "steady":
      return "Steady from the start";
    case "early":
      return null;
  }
}

/** CS at 10 over the player's games on a champion, from zero, as a small line. Needs two values. */
function Sparkline(props: { values: number[] }) {
  return (
    <LineChart
      class="sparkline"
      width={100}
      height={30}
      stretch
      yFromZero
      pad={2}
      lines={[{ points: props.values.map((value, i) => [i, value] as const) }]}
      says={(i) => `Games ${i + 1} to ${i + WINDOW} · ${whole(props.values[i] ?? 0)} CS at 10`}
    />
  );
}

/**
 * The player's champions as art cards, most played first, the same on Home and their profile: the
 * name over the games played, the win rate beside them, in the skin they wear most, then where
 * their curve on the champion stands and the curve itself. A card opens the champion.
 */
export function ChampionCards(props: {
  games: GameRecord[];
  catalog: Catalog;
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
              <Show when={c().rolling.length > 1 || progressText(c().progress)}>
                <span class="pool-note">
                  <span>{progressText(c().progress)}</span>
                  <Show when={c().rolling.length > 1}>
                    <Sparkline values={c().rolling} />
                  </Show>
                </span>
              </Show>
            </button>
          </li>
        )}
      </For>
    </ul>
  );
}
