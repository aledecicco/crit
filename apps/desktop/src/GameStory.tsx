import { createMemo, For, Loading, Show } from "solid-js";
import { fetchTimelines } from "./api";
import { whole } from "./format";
import { GoldGraph } from "./GoldGraph";
import { goldGraph } from "./gold";
import { recorded, withSteals } from "./recorded";
import { fightsText, laneText, story, summary } from "./story";
import type { GameRecord, Timelines } from "./types";

/**
 * How one of the player's games went: the game in a sentence and its fights counted, the gold
 * between the teams as a chart with each team's fights and objectives on it and the ones that
 * turned the game written there, the lane at ten minutes, and the player's numbers beside their
 * usual on the champion. The game's moments in order are the review's one timeline, under it.
 * Riot's record of the game tells all of it. Until Riot has the game, what it showed as it was
 * played tells its fights and objectives, with no gold and no lane; without the stats server the
 * gold is drawn from those too, for any game.
 */
export function GameStory(props: {
  game: GameRecord;
  name: (slug: string) => string;
  online?: boolean;
  /** Told the second of the game a mark on the chart stands at, when the player picks it. */
  onPick?: (at: number) => void;
}) {
  const data = createMemo(() =>
    props.online ? fetchTimelines().catch((): Timelines | null => null) : Promise.resolve(null),
  );
  const found = () => {
    const all = data()?.games ?? [];
    const own = all.find((g) => g.ended_at === props.game.ended_at);
    const timeline = own ? withSteals(own.timeline, props.game) : recorded(props.game, !props.online);
    if (!timeline) return null;
    const told = story(
      timeline,
      all.map((g) => g.timeline),
    );
    const top = [summary(told, timeline.win), fightsText(told.fights)].filter(Boolean).join(" ");
    const drawn = goldGraph(timeline) !== null;
    return top || told.lane || told.usual.length > 0 || drawn ? { told, top, timeline } : null;
  };
  return (
    <Loading fallback={null}>
      <Show when={found()}>
        {(f) => (
          <section class="game-story" aria-label="How the game went">
            <h4>How the game went</h4>
            <Show when={f().top}>{(top) => <p class="story-summary">{top()}</p>}</Show>
            <GoldGraph timeline={f().timeline} swings={f().told.swings} onPick={props.onPick} />
            <Show when={f().told.lane}>
              {(lane) => (
                <p class={["story-lane", lane().verdict]}>
                  <span class="time">10:00</span>
                  <b>
                    Lane
                    <Show when={props.game.opponent}>{(o) => <> against {props.name(o())}</>}</Show>
                  </b>
                  <span>{laneText(lane())}</span>
                </p>
              )}
            </Show>
            <Show when={f().told.usual.length > 0}>
              <table class="story-usual">
                <thead>
                  <tr>
                    <th scope="col">Against your usual</th>
                    <th scope="col">This game</th>
                    <th scope="col">Your {props.name(props.game.champion)}</th>
                  </tr>
                </thead>
                <tbody>
                  <For each={f().told.usual}>
                    {(row) => (
                      <tr>
                        <th scope="row">{row.label}</th>
                        <td class={{ better: row.more ? row.yours > row.usual : row.yours < row.usual }}>
                          {whole(row.yours)}
                        </td>
                        <td class={{ better: row.more ? row.usual > row.yours : row.usual < row.yours }}>
                          {whole(row.usual)}
                        </td>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
            </Show>
          </section>
        )}
      </Show>
    </Loading>
  );
}
