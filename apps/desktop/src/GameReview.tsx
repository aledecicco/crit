import { createDeferred, createSignal, For, Show } from "solid-js";
import { fetchClipKills, fetchTimelines, makeClips, readClip, saveStory, submitGame } from "./api";
import { BadgePlate } from "./BadgePlates";
import type { Rarity } from "./badges";
import { SUBMITTED_TEXT } from "./boards";
import { underConstruction } from "./construction";
import { type Fight, fights, lostAfter } from "./fights";
import { clock } from "./format";
import { GamePart } from "./GamePart";
import { GameStory } from "./GameStory";
import { GoalVerdict } from "./GoalCard";
import { useLean } from "./lean";
import { type Entry, kept } from "./liveMoments";
import { hasLanes } from "./modes";
import { OneThing } from "./OneThing";
import { PLACE_TEXT, type Place, places } from "./place";
import { LEAD, stepText, UNAVAILABLE, watchFrom } from "./replay";
import { causes, PATTERN_TEXT, pattern, verdict } from "./review";
import { failure } from "./States";
import { toast, toastFailure } from "./Toast";
import type { Badge, Death, GameRecord } from "./types";
import { ConstructionNote } from "./UnderConstruction";
import { cutStory, streakName } from "./upright";

function Result(props: { won: boolean | null }) {
  return (
    <Show when={props.won !== null}>
      <span class={props.won ? "win" : "loss"}>{props.won ? "Win" : "Loss"}</span>
    </Show>
  );
}

/**
 * What the player earned in one of their games: how the focus goal went and the badges, side by
 * side as plates. Nothing when it earned neither, as when the game holds no badge data.
 */
export function GameHighlights(props: {
  game: GameRecord;
  badges: Badge[];
  /** How rare each badge is, by id. */
  rarity?: Map<string, Rarity>;
  /** Goals met in a row up to this game, when it is the latest. */
  streak?: number;
}) {
  return (
    <Show when={props.game.goal || props.badges.length > 0}>
      <ul class="shelf game-highlights" aria-label="Goal and badges">
        <Show when={props.game.goal}>{(goal) => <GoalVerdict result={goal()} streak={props.streak} />}</Show>
        <For each={props.badges}>{(b) => <BadgePlate badge={b} rarity={props.rarity?.get(b.id)} />}</For>
      </ul>
    </Show>
  );
}

/**
 * One of the player's games looked back on: the clear, the boards, the one thing, clips, a note and
 * the game in order, each death told in full among what went the player's way. A game without lanes shows the player's part in it against their own team instead.
 */
export function GameReview(props: {
  game: GameRecord;
  name: (slug: string) => string;
  onChange: () => void;
  /** Whether the Crit stats server answers: the boards and usual numbers need it. */
  online?: boolean;
}) {
  const [opened, setOpened] = createSignal<{ at: number; text: string } | null>(null);
  const [watching, setWatching] = createSignal(false);
  const watch = async (at: number) => {
    const gameId = props.game.game_id;
    if (gameId === null) return;
    setWatching(true);
    await watchFrom(gameId, at, (text) => setOpened({ at, text }));
    setWatching(false);
  };
  /** The line of the timeline a click on the chart asked for, by its time. */
  const [picked, setPicked] = createSignal<string | null>(null);
  /** What tells one line of the timeline from the others, two of one second included. */
  const keyOf = (line: { death: Death } | { moment: Entry }) =>
    "moment" in line ? `moment ${line.moment.key}` : `death ${line.death.at}`;
  let listed: HTMLOListElement | undefined;
  /**
   * Goes to what the chart marks at `at` seconds: the fight or objective at or just after it,
   * else whatever the timeline has nearest.
   */
  const pick = (at: number) => {
    const all = lines();
    const marked = all.find(
      (line) =>
        "moment" in line &&
        line.at >= at - 1 &&
        line.at <= at + 90 &&
        (line.moment.mark.kind === "fight" || line.moment.mark.kind === "objective"),
    );
    const nearest = all.toSorted((a, b) => Math.abs(a.at - at) - Math.abs(b.at - at))[0];
    const found = marked ?? nearest;
    if (!found) return;
    const key = keyOf(found);
    setPicked(key);
    queueMicrotask(() =>
      [...(listed?.children ?? [])]
        .find((li) => (li as HTMLElement).dataset.line === key)
        ?.scrollIntoView?.({ block: "center", behavior: "smooth" }),
    );
  };
  /** The game in order: each death, and between them what went the player's way and what else was lost. */
  const lines = (): ({ at: number; death: Death } | { at: number; moment: Entry })[] =>
    [
      ...props.game.deaths.map((death) => ({ at: death.at, death })),
      ...kept(props.game, props.name).map((moment) => ({ at: moment.at, moment })),
    ].toSorted((a, b) => a.at - b.at);
  const lean = useLean(() => props.online === true);
  // Where each death was, once Riot's record of the game is in: it places every kill.
  const where = createDeferred(
    (): Map<number, Place> | Promise<Map<number, Place>> => {
      const game = props.game;
      if (!props.online) return new Map();
      return fetchTimelines().then(
        (all) => places(game, all.games.find((g) => g.ended_at === game.ended_at)?.timeline ?? null),
        () => new Map(),
      );
    },
    { loadingValue: new Map<number, Place>() },
  );
  // The game's fights, from Riot's record of it once that is in, else from the kills the game showed.
  const fought = createDeferred(
    (): Fight[] | Promise<Fight[]> => {
      const game = props.game;
      const own = fights(game.team_kills ?? []);
      if (!props.online) return own;
      return fetchTimelines().then(
        (all) => {
          const kills = all.games.find((g) => g.ended_at === game.ended_at)?.timeline.kills;
          return kills ? fights(kills) : own;
        },
        () => own,
      );
    },
    { loadingValue: [] as Fight[] },
  );
  // What the deaths have in common is advice for a lane: in a game of one long fight it says nothing.
  const repeated = () => pattern(props.game.deaths);
  // The boards, the story and the one thing measure a game by its lane and the usual pace of its role.
  const laned = () => hasLanes(props.game.mode);

  return (
    <section class="game-review" aria-label="Game review">
      <h3>
        {props.name(props.game.champion)}
        <Show when={props.game.opponent}>{(o) => <span class="dim"> vs {props.name(o())}</span>}</Show>{" "}
        <Result won={props.game.won} /> <span class="dim">· {clock(props.game.seconds)}</span>
      </h3>
      <Show when={!underConstruction("boards") && laned() && props.game.game_id !== null && props.game.player}>
        <GameBoards endedAt={props.game.ended_at} online={props.online} />
      </Show>
      <Show when={laned()}>
        <GameStory game={props.game} name={props.name} online={props.online} onPick={pick} />
        <OneThing game={props.game} name={props.name(props.game.champion)} online={props.online} />
      </Show>
      <Show when={!laned()}>
        <GamePart game={props.game} name={props.name} />
      </Show>
      <Show when={props.game.game_id}>
        {(id) =>
          underConstruction("clips") ? (
            <ConstructionNote feature="clips" />
          ) : (
            <Clips gameId={id()} champion={props.name(props.game.champion)} />
          )
        }
      </Show>
      <Show when={props.game.deaths.length === 0}>
        <p>No deaths.</p>
      </Show>
      <Show when={lines().length > 0}>
        <Show when={laned() && repeated()}>{(p) => <p class="pattern">{PATTERN_TEXT[p().cause](p().count)}</p>}</Show>
        <ol class="deaths" aria-label="Timeline" ref={listed}>
          <For each={lines()}>
            {(line) =>
              "moment" in line ? (
                <li class={["moment", line.moment.tone, { picked: picked() === keyOf(line) }]} data-line={keyOf(line)}>
                  <span class="time">{clock(line.at)}</span>
                  <span class="what">{line.moment.text}</span>
                  <For each={line.moment.calls}>{(call) => <span class="call">{call}</span>}</For>
                  <Show when={line.moment.company}>{(company) => <span class="company">{company()}</span>}</Show>
                  <Show when={line.moment.sides}>
                    {(sides) => (
                      <span class="sides">
                        <For each={sides()}>
                          {(side, i) => (
                            <span class={i() === 0 ? "ours" : "theirs"}>
                              <For each={side}>
                                {(fighter) => (
                                  <span class={{ died: fighter.died, me: fighter.me }}>{fighter.name}</span>
                                )}
                              </For>
                            </span>
                          )}
                        </For>
                      </span>
                    )}
                  </Show>
                  <Show when={props.game.game_id !== null}>
                    <button type="button" class="link" disabled={watching()} onClick={() => void watch(line.at)}>
                      Watch from {clock(Math.max(0, line.at - LEAD))}
                    </button>
                  </Show>
                  <Show when={opened()?.at === line.at}>
                    <p class="meta" role="status">
                      {opened()?.text}
                    </p>
                  </Show>
                </li>
              ) : (
                deathLine(line.death)
              )
            }
          </For>
        </ol>
      </Show>
    </section>
  );

  function deathLine(death: Death) {
    return (
      <li class={{ picked: picked() === keyOf({ death }) }} data-line={keyOf({ death })}>
        <span class="time">{clock(death.at)}</span>
        <span>{death.killer ? `Killed by ${props.name(death.killer)}` : "Executed"}</span>
        <Show
          when={death.killer ? verdict(death, props.name, { place: where().get(death.at), lean: lean(death) }) : null}
        >
          {(v) => <span class="why">{v().reason}</span>}
        </Show>
        <ul class="causes">
          <Show when={where().get(death.at)}>{(place) => <li class="place">{PLACE_TEXT[place()]}</li>}</Show>
          <For each={causes(death, props.name)}>{(c) => <li class={c.cause}>{c.text}</li>}</For>
          <Show when={laned() && lostAfter(death.at, fought())}>
            {(fight) => (
              <li class="fight">
                Your team then lost a fight, {fight().ours} for {fight().theirs}
              </li>
            )}
          </Show>
        </ul>
        <Show when={props.game.game_id !== null}>
          <button type="button" class="link" disabled={watching()} onClick={() => void watch(death.at)}>
            Watch from {clock(Math.max(0, death.at - LEAD))}
          </button>
        </Show>
        <Show when={opened()?.at === death.at}>
          <p class="meta" role="status">
            {opened()?.text}
          </p>
        </Show>
      </li>
    );
  }
}

/** Puts the game on the boards of its role, with numbers the server reads from Riot's record. */
function GameBoards(props: { endedAt: number; online?: boolean }) {
  // One send at a time: a second press while the first is on its way would send the game twice.
  const [sending, setSending] = createSignal(false);
  const submit = async () => {
    setSending(true);
    try {
      toast(SUBMITTED_TEXT(await submitGame(props.endedAt)));
    } catch (e) {
      toastFailure("Could not send the game.", e);
    } finally {
      setSending(false);
    }
  };
  return (
    <p class="game-boards">
      <button type="button" disabled={!props.online || sending()} onClick={() => void submit()}>
        Put this game on the boards
      </button>
    </p>
  );
}

/** Films the game's best moments from its replay, slowed and closed in on, into video files. */
function Clips(props: { gameId: number; champion: string }) {
  const [text, setText] = createSignal("");
  const [made, setMade] = createSignal<string[]>([]);
  const [making, setMaking] = createSignal(false);
  const make = async () => {
    setMaking(true);
    setMade([]);
    setText("Opening…");
    let filming = { made: [] as string[], total: 0 };
    const clipsMade = () => `${filming.made.length} of ${filming.total} clips made`;
    try {
      const opened = await makeClips(props.gameId, (step) => {
        if (step.step === "filming") {
          filming = step;
          setMade(step.made);
        }
        setText(stepText(step));
      });
      setText(opened === "watching" ? `${clipsMade()}, in your Videos folder under Crit.` : UNAVAILABLE);
    } catch (e) {
      setText(filming.total > 0 ? failure(`${clipsMade()}. Stopped early.`, e) : failure("Could not make clips.", e));
    }
    setMaking(false);
  };
  return (
    <div class="clips">
      <button type="button" disabled={making()} onClick={() => void make()}>
        Make highlight clips
      </button>
      <Show when={text()}>
        <span class="meta" role="status">
          {" "}
          {text()}
        </span>
      </Show>
      <Show when={made().length > 0}>
        <ul class="dim">
          <For each={made()}>
            {(path, i) => (
              <li>
                {path} <StoryButton clip={path} gameId={props.gameId} index={i()} champion={props.champion} />
              </li>
            )}
          </For>
        </ul>
      </Show>
    </div>
  );
}

/**
 * Recuts one clip upright for a phone, captioned with the champion and the play, and saves it
 * beside the clip: the file Instagram stories and reels take.
 */
function StoryButton(props: { clip: string; gameId: number; index: number; champion: string }) {
  const [text, setText] = createSignal("");
  const [cutting, setCutting] = createSignal(false);
  const cut = async () => {
    setCutting(true);
    setText("Cutting…");
    try {
      const kills = await fetchClipKills(props.gameId).catch((): number[] => []);
      const caption = { title: props.champion, line: streakName(kills[props.index] ?? 0) };
      const story = await cutStory(await readClip(props.clip), caption, (share) =>
        setText(`Cutting… ${Math.round(share * 100)}%`),
      );
      const saved = await saveStory(props.clip, story.extension, story.video);
      setText("");
      toast(`Saved: ${saved}`);
    } catch (e) {
      setText("");
      toastFailure("Could not cut it.", e);
    }
    setCutting(false);
  };
  return (
    <>
      <button type="button" disabled={cutting()} onClick={() => void cut()}>
        Cut for stories
      </button>
      <Show when={text()}>
        <span class="meta" role="status">
          {" "}
          {text()}
        </span>
      </Show>
    </>
  );
}
