import { For, Show } from "solid-js";
import { championById, championBySlug } from "./catalog";
import { CS_TO_WIN } from "./duelGoals";
import { type Goal, goals, lockedPicks, recordText, rival, ruleLabel, verdictText } from "./duels";
import { ChampionIcon } from "./GameIcons";
import { Icon, type IconName } from "./icons";
import type { Catalog, Duel, DuelLive, DuelView } from "./types";

const GOAL_ICON: Record<Goal["rule"], IconName> = {
  FIRST_BLOOD: "sword",
  HUNDRED_CS: "minion",
  FIRST_TOWER: "tower",
};

/**
 * A duel across champion select, the game and its end: both players face to face, what it is
 * played to as goals that fill in while the game runs, anything that would keep it from counting,
 * and the verdict the moment the game decides it.
 */
export function DuelStage(props: {
  duel: Duel;
  view: DuelView;
  catalog: Catalog;
  /** The duel in its game; absent in champion select. */
  live?: DuelLive | null;
  /** The champions shown in champion select, by id, as (mine, theirs); the set ones stand in for an empty pick. */
  shown?: [number | null, number | null];
  /** What would keep the duel from counting, while it can still be fixed. */
  warnings?: string[];
  /** How it ended, when the server has said: it leads over the game's own verdict. */
  result?: { title: string; line: string; won: boolean | null } | null;
  /** Where the duel stands, in a sentence, while nothing is decided. */
  status?: string | null;
}) {
  const other = () => rival(props.duel, props.view.me);
  const versus = () => props.view.home.versus.find((v) => v.opponent.puuid === other().puuid);
  const locked = () => lockedPicks(props.duel, props.view.me);
  /** Each side's champion: as the game has it, else as champion select shows it, else as the duel sets it. */
  const slug = (side: 0 | 1) => {
    const live = props.live?.champions[side];
    if (live) return championBySlug(props.catalog, live)?.slug ?? null;
    return championById(props.catalog, props.shown?.[side] ?? locked()?.[side] ?? null)?.slug ?? null;
  };
  const verdict = () => {
    if (props.result) return props.result;
    const told = verdictText(props.live, other().name);
    if (!told) return null;
    return { ...told, won: props.live?.void_reason ? null : (props.live?.verdict?.won ?? null) };
  };
  const list = () => goals(props.duel.terms.rule, props.live, other().name);
  const share = (cs: number) => `${Math.min(100, (cs / CS_TO_WIN) * 100)}%`;
  const portrait = (side: 0 | 1) => (
    <Show when={slug(side)}>{(s) => <ChampionIcon catalog={props.catalog} slug={s()} size={72} />}</Show>
  );

  return (
    <section
      class={["duel-stage", verdict() ? (verdict()?.won === null ? "void" : verdict()?.won ? "won" : "lost") : ""]}
      aria-label={`Duel against ${other().name}`}
    >
      <p class="duel-kicker">
        <span class="tally" aria-hidden="true" />
        {props.duel.ranked ? "Season duel" : "Duel"} · {ruleLabel(props.duel.terms.rule)}
      </p>
      <div class="duel-versus">
        <div class="duel-side">
          {portrait(1)}
          <strong>{other().name}</strong>
          <Show when={versus()} fallback={<span class="dim">First duel between you</span>}>
            {(v) => <span class="dim">You are {recordText(v().record)} against them</span>}
          </Show>
        </div>
        <span class="duel-vs" aria-hidden="true">
          VS
        </span>
        <div class="duel-side mine">
          {portrait(0)}
          <strong>You</strong>
          <span class="dim">{props.status ?? " "}</span>
        </div>
      </div>
      <Show when={verdict()}>
        {(v) => (
          <p class="duel-verdict" role="status">
            <strong>{v().title}</strong>
            <span>{v().line}</span>
          </p>
        )}
      </Show>
      <Show when={props.live || !props.result}>
        <ul class="duel-goals" aria-label="Played to">
          <For each={list()}>
            {(goal) => (
              <li class={{ mine: goal.taken === "mine", theirs: goal.taken === "theirs" }}>
                <Icon name={GOAL_ICON[goal.rule]} size={22} />
                <b>{goal.label}</b>
                <span class="told">{goal.told}</span>
                <Show when={goal.race}>
                  {(race) => (
                    <span
                      class="duel-race"
                      role="img"
                      aria-label={`You ${race()[0]} CS, ${other().name} ${race()[1]} CS`}
                    >
                      <span class="lane mine" style={{ "--to": share(race()[0]) }}>
                        <i />
                        <em>{race()[0]}</em>
                      </span>
                      <span class="lane theirs" style={{ "--to": share(race()[1]) }}>
                        <i />
                        <em>{race()[1]}</em>
                      </span>
                    </span>
                  )}
                </Show>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <Show when={(props.warnings?.length ?? 0) > 0}>
        <ul class="duel-warnings" role="alert">
          <For each={props.warnings}>
            {(warning) => (
              <li>
                <Icon name="alert" size={18} />
                {warning}
              </li>
            )}
          </For>
        </ul>
      </Show>
    </section>
  );
}
