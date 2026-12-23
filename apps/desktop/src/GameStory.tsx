import { createMemo, createSignal, For, Loading, Show } from "solid-js";
import { fetchTimelines } from "./api";
import { winner } from "./fights";
import { clock, whole } from "./format";
import { GoldGraph } from "./GoldGraph";
import { goldGraph } from "./gold";
import { recorded, withSteals } from "./recorded";
import { LEAD, watchFrom } from "./replay";
import { fightsText, fightText, happenedText, laneText, type Story, story, summary, swingText } from "./story";
import type { GameRecord, Timelines } from "./types";

/** One line of the story, in the order the game went; `tone` is which way it went for the player's team. */
interface Moment {
  at: number;
  tone: "gained" | "lost" | "even";
  title: string;
  lines: string[];
}

/** The turning points, and between them the deaths the enemy turned into an objective and the fights. */
function moments(s: Story): Moment[] {
  const turning = s.swings.map(
    (swing): Moment => ({
      at: swing.from * 60,
      tone: swing.change > 0 ? "gained" : "lost",
      title: swingText(swing),
      lines: happenedText(swing.happened),
    }),
  );
  const inSwing = (at: number) => s.swings.some((swing) => at >= swing.from * 60 && at < swing.to * 60);
  const deaths = s.costly
    .filter((death) => !inSwing(death.at))
    .map((death): Moment => {
      const title = `After your death, the enemy took ${death.lost.join(" and ")}.`;
      return { at: death.at, tone: "lost", title, lines: [] };
    });
  const fought = s.fought
    .filter((fight) => !inSwing(fight.at / 1000))
    .map((fight): Moment => {
      const side = winner(fight);
      return {
        at: Math.floor(fight.at / 1000),
        tone: side === "ours" ? "gained" : side === "theirs" ? "lost" : "even",
        title: fightText(fight).replace(/\.$/, fight.mine ? ", with you in it." : ", without you."),
        lines: [],
      };
    });
  return [...turning, ...deaths, ...fought].sort((a, b) => a.at - b.at);
}

/**
 * How one of the player's games went: the game in a sentence and its fights counted, the gold
 * between the teams as a chart with each team's fights and objectives under it, the lane at ten
 * minutes, the minutes the gold moved most with what happened in them, each other fight, a jump
 * into the replay from any of them, and the player's numbers beside their usual on the champion.
 * Riot's record of the game tells all of it. Until Riot has the game, what it showed as it was
 * played tells its fights and objectives, with no gold and no lane; without the stats server the
 * gold is drawn from those too, for any game.
 */
export function GameStory(props: { game: GameRecord; name: (slug: string) => string; online?: boolean }) {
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
    const list = moments(told);
    const top = [summary(told, timeline.win), fightsText(told.fights)].filter(Boolean).join(" ");
    const drawn = goldGraph(timeline) !== null;
    return top || told.lane || list.length > 0 || told.usual.length > 0 || drawn ? { told, list, top, timeline } : null;
  };
  const [status, setStatus] = createSignal<{ at: number; text: string } | null>(null);
  const [watching, setWatching] = createSignal(false);
  const watch = async (at: number) => {
    const gameId = props.game.game_id;
    if (gameId === null) return;
    setWatching(true);
    await watchFrom(gameId, at, (text) => setStatus({ at, text }));
    setWatching(false);
  };
  return (
    <Loading fallback={null}>
      <Show when={found()}>
        {(f) => (
          <section class="game-story" aria-label="How the game went">
            <h4>How the game went</h4>
            <Show when={f().top}>{(top) => <p class="story-summary">{top()}</p>}</Show>
            <GoldGraph timeline={f().timeline} swings={f().told.swings} />
            <ol class="story-moments">
              <Show when={f().told.lane}>
                {(lane) => (
                  <li class={["lane", lane().verdict]}>
                    <span class="time">10:00</span>
                    <b>
                      Lane
                      <Show when={props.game.opponent}>{(o) => <> against {props.name(o())}</>}</Show>
                    </b>
                    <p>{laneText(lane())}</p>
                  </li>
                )}
              </Show>
              <For each={f().list}>
                {(m) => (
                  <li class={m.tone}>
                    <span class="time">{clock(m.at)}</span>
                    <b>{m.title}</b>
                    <Show when={m.lines.length > 0}>
                      <p>{m.lines.join(" ")}</p>
                    </Show>
                    <Show when={props.game.game_id !== null}>
                      <button type="button" class="link" disabled={watching()} onClick={() => void watch(m.at)}>
                        Watch from {clock(Math.max(0, m.at - LEAD))}
                      </button>
                    </Show>
                    <Show when={status()?.at === m.at}>
                      <p class="meta" role="status">
                        {status()?.text}
                      </p>
                    </Show>
                  </li>
                )}
              </For>
            </ol>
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
