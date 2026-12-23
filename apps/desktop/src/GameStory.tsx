import type { JSX } from "@solidjs/web";
import { createMemo, For, Loading, Show } from "solid-js";
import { fetchTimelines } from "./api";
import { whole } from "./format";
import { GoldGraph } from "./GoldGraph";
import { goldGraph } from "./gold";
import { recorded, withSteals } from "./recorded";
import { winner } from "./fights";
import { Icon } from "./icons";
import { laneText, story, summary, tally } from "./story";
import type { GameRecord, Timelines } from "./types";

/**
 * How one of the player's games went: the game in a sentence, then its score in fights and in each
 * kind of objective, the gold between the teams as a chart with each team's fights and objectives
 * on it and the ones that turned the game written there, the lane at ten minutes, what the review
 * gives it to show under that (the one thing), and the player's numbers beside their usual on the
 * champion. The game's moments in order are the review's one timeline, under it.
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
  /** Shown under the chart, and alone for a game with no story. */
  children?: JSX.Element;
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
    const top = summary(told, timeline.win);
    const counts = tally(timeline);
    const drawn = goldGraph(timeline) !== null;
    return top || told.lane || told.usual.length > 0 || drawn ? { told, top, timeline, counts } : null;
  };
  return (
    <Loading fallback={null}>
      <Show when={found()} fallback={props.children}>
        {(f) => (
          <section class="game-story" aria-label="How the game went">
            <h4>How the game went</h4>
            <Show when={f().top}>{(top) => <p class="story-summary">{top()}</p>}</Show>
            <Show when={f().told.fights.all > 0 || f().counts.length > 0}>
              <dl class="story-score">
                <Show when={f().told.fights.all > 0}>
                  <div class="fights">
                    <dt>
                      <Icon name="fight" size={14} /> Fights
                    </dt>
                    <dd>
                      <b class="ours">{String(f().told.fights.won)}</b>
                      <span>–</span>
                      <b class="theirs">{String(f().told.fights.lost)}</b>
                    </dd>
                    <dd class="pips" aria-hidden="true">
                      <For each={f().told.fought}>
                        {(fight) => <i class={[winner(fight), { without: !fight.mine }]} />}
                      </For>
                    </dd>
                    <dd class="note">
                      You were in {f().told.fights.mine} of {f().told.fights.all}
                    </dd>
                  </div>
                </Show>
                <For each={f().counts}>
                  {(count) => (
                    <div>
                      <dt>
                        <Icon name={count.glyph} size={14} /> {count.label}
                      </dt>
                      <dd>
                        <b class="ours">{String(count.ours)}</b>
                        <span>–</span>
                        <b class="theirs">{String(count.theirs)}</b>
                      </dd>
                    </div>
                  )}
                </For>
              </dl>
            </Show>
            <GoldGraph timeline={f().timeline} onPick={props.onPick} />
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
            {props.children}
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
