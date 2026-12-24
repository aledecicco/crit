import { createDeferred, For, Show } from "solid-js";
import { fetchGames } from "./api";
import { FULL_CLEAR, fullClear, preciseClock } from "./clear";
import type { GameRecord } from "./types";

/** A split against the fastest clear's, signed to the tenth: "+0.8", "−1.2". */
const gapText = (seconds: number) => `${seconds > 0 ? "+" : "−"}${Math.abs(seconds).toFixed(1)}`;

/** The game with the fastest full clear among `games`, on one champion or on any; null with none. */
export const fastestClear = (games: GameRecord[], champion?: string): GameRecord | null =>
  games
    .filter((g) => (champion === undefined || g.champion === champion) && fullClear(g.first_clear) !== null)
    .toSorted((a, b) => (fullClear(a.first_clear) ?? 0) - (fullClear(b.first_clear) ?? 0))[0] ?? null;

/** The fastest clears a game's is set against: on its champion, and on any. */
interface Fastest {
  champion: GameRecord | null;
  any: GameRecord | null;
}
const NONE: Fastest = { champion: null, any: null };

/**
 * A jungler's first clear in one of their games: its time, their fastest on the champion and on any
 * champion in every other game (once when they are one game), and each camp with how far it stood from the champion's fastest.
 * Nothing off the jungle.
 */
export function FirstClear(props: { game: GameRecord; name: (slug: string) => string }) {
  // The fastest are read from the player's other games; the clear stands without them meanwhile.
  const fastest = createDeferred(
    (): Fastest | Promise<Fastest> => {
      const game = props.game;
      if (game.first_clear.length === 0) return NONE;
      return fetchGames().then(
        (all) => {
          const others = all.filter((g) => g.ended_at !== game.ended_at);
          return { champion: fastestClear(others, game.champion), any: fastestClear(others) };
        },
        () => NONE,
      );
    },
    { loadingValue: NONE },
  );
  const best = () => fastest().champion?.first_clear;
  const camps = () => props.game.first_clear;
  const full = () => fullClear(camps());
  const beats = (other: GameRecord | null) => {
    const [mine, theirs] = [full(), other ? fullClear(other.first_clear) : null];
    return mine !== null && theirs !== null && mine < theirs;
  };
  const champion = () => props.name(props.game.champion);
  return (
    <Show when={camps().length > 0}>
      <section class="first-clear" aria-label="First clear">
        <div class="thirds">
          <span class="third">
            <b>First clear</b>
            <span>
              {preciseClock(camps().at(-1) ?? 0)}
              <Show when={full() === null}>
                <small>
                  {" "}
                  {camps().length} of {FULL_CLEAR} camps
                </small>
              </Show>
            </span>
          </span>
          <Show when={fastest().champion !== fastest().any && fastest().champion}>
            {(game) => (
              <span class="third">
                <b>Fastest on {champion()}</b>
                <span>{preciseClock(fullClear(game().first_clear) ?? 0)}</span>
              </span>
            )}
          </Show>
          <Show when={fastest().any}>
            {(game) => (
              <span class="third">
                <b>Fastest of all</b>
                <span>
                  {preciseClock(fullClear(game().first_clear) ?? 0)} <small>{props.name(game().champion)}</small>
                </span>
              </span>
            )}
          </Show>
          <Show when={beats(fastest().any)}>
            <span class="best">Your fastest clear</span>
          </Show>
          <Show when={!beats(fastest().any) && beats(fastest().champion)}>
            <span class="best">Your fastest on {champion()}</span>
          </Show>
        </div>
        <ol class="clear-camps" aria-label="Camps">
          <For each={camps()}>
            {(at, i) => {
              const gap = () => {
                const theirs = best()?.[i()];
                return theirs === undefined ? null : Math.round((at - theirs) * 10) / 10;
              };
              return (
                <li>
                  <b>{i() + 1}</b>
                  <span>{preciseClock(at)}</span>
                  <Show when={gap()} keyed>
                    {(by) => <small class={by > 0 ? "bad" : "good"}>{gapText(by)}</small>}
                  </Show>
                </li>
              );
            }}
          </For>
        </ol>
      </section>
    </Show>
  );
}
