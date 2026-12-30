import { createMemo, Errored, For, Loading, Show } from "solid-js";
import { fetchModeStats } from "./api";
import { championById } from "./catalog";
import { champions, readComp } from "./comp";
import { percent, plural } from "./format";
import { ChampionIcon } from "./GameIcons";
import { hasNumbers, MODE_LABEL } from "./modes";
import { Skeleton } from "./States";
import type { Catalog, ChampionId, ChampionSummary, ChampSelect, ModeStats } from "./types";

/** Fewer games than this in the mode say too little about a champion to rank it. */
export const MIN_MODE_GAMES = 50;
/** A bench champion is called out once it wins this much more often than the player's own. */
export const BETTER_BY = 0.01;

export interface Rated {
  champion: ChampionSummary;
  /** Its win rate in the mode; null without enough games behind it. */
  rate: number | null;
  games: number;
}

/** A champion's standing in a mode without roles. */
export function rated(champion: ChampionSummary, stats: ModeStats): Rated {
  const row = stats.rows.find((r) => r.champion === champion.id);
  const games = row?.games ?? 0;
  return { champion, games, rate: row && games >= MIN_MODE_GAMES ? row.wins / games : null };
}

/** The bench, best in the mode first; champions without numbers last, in the bench's own order. */
export function benchOrder(bench: Rated[]): Rated[] {
  return bench.toSorted((a, b) => (b.rate ?? -1) - (a.rate ?? -1));
}

/** The mean win rate of a team's champions in the mode; null until three of them have numbers. */
export function teamRate(team: Rated[]): number | null {
  const rates = team.flatMap((r) => (r.rate === null ? [] : [r.rate]));
  return rates.length >= 3 ? rates.reduce((sum, r) => sum + r, 0) / rates.length : null;
}

/**
 * Champion select in a mode without lanes or bans, such as ARAM: how the player's champion does in
 * the mode, the bench ranked by it with the ones that do better called out, how both teams stand,
 * and the shape of the team. A mode without numbers (Arena and the special modes) keeps the bench
 * and the team's shape, and says nothing of the numbers it does not have. A click opens a champion's page; taking one from the bench stays the
 * player's, in the client.
 */
export function ModeDraft(props: {
  select: ChampSelect;
  catalog: Catalog;
  /** The bench and the player's own champion, which lead while a swap is still open, or the teams, which follow the build. */
  part: "bench" | "teams";
  onOpen: (slug: string) => void;
}) {
  // A mode Crit has no numbers for is never asked about: its bench and teams still show.
  const stats = createMemo((): ModeStats | Promise<ModeStats> =>
    hasNumbers(props.select.mode)
      ? fetchModeStats(props.select.mode)
      : { patch: props.catalog.patch, mode: props.select.mode, total_matches: 0, rows: [] },
  );
  const found = (ids: (ChampionId | null)[]) => ids.flatMap((id) => championById(props.catalog, id) ?? []);
  const mine = () => found([props.select.allies.find((p) => p.is_me)?.champion ?? null])[0];
  const rate = (c: ChampionSummary) => rated(c, stats());
  const bench = () => benchOrder(found(props.select.bench).map(rate));
  const better = (r: Rated) => {
    const own = mine();
    const base = own ? rate(own).rate : null;
    return r.rate !== null && base !== null && r.rate - base >= BETTER_BY;
  };
  const side = (ids: (ChampionId | null)[]) => found(ids).map(rate);
  const yours = () => side(props.select.allies.map((p) => p.champion));
  const theirs = () => side(props.select.enemies.map((p) => p.champion));
  const comp = () =>
    readComp(
      champions(
        props.select.allies.map((p) => p.champion),
        props.catalog.champions,
      ),
      champions(
        props.select.enemies.map((p) => p.champion),
        props.catalog.champions,
      ),
    );
  const mode = () => MODE_LABEL[props.select.mode];
  /** Whether any numbers came for the mode: none do for Arena, the special modes, or a patch just out. */
  const known = () => stats().rows.length > 0;
  /** A mode whose numbers have not come yet says so; a mode that never has any says nothing. */
  const unknown = () => (hasNumbers(props.select.mode) ? `No ${mode()} numbers this patch yet.` : null);

  return (
    <Errored fallback={null}>
      <Loading
        fallback={props.part === "bench" ? <Skeleton label="Loading the mode's numbers…" rows={3} height={48} /> : null}
      >
        <Show when={props.part === "bench" && !known() && unknown()}>
          {(line) => <p class="meta mode-thin">{line()}</p>}
        </Show>
        <Show when={props.part === "bench" && mine()}>
          {(c) => (
            <Show
              when={rate(c()).rate}
              fallback={
                <Show when={known()}>
                  <p class="meta mode-thin">
                    Too few {mode()} games on {c().name} this patch to rate it.
                  </p>
                </Show>
              }
            >
              {(won) => (
                <section class="draft-help mode-own" aria-label={`Your champion in ${mode()}`}>
                  <span class="third">
                    <b>
                      {c().name} in {mode()}
                    </b>
                    <span>{percent(won())}</span>
                  </span>
                  <span class="meta">{plural(rate(c()).games, "game")} this patch</span>
                </section>
              )}
            </Show>
          )}
        </Show>
        <Show when={props.part === "bench" && bench().length > 0}>
          <section class="draft-help picks mode-bench" aria-label="Bench">
            <header class="help-head">
              <h3>Bench</h3>
              <Show when={known()}>
                <span class="label">Best in {mode()} first</span>
              </Show>
            </header>
            <ol class="suggestions">
              <For each={bench()} keyed={(r) => r.champion.id}>
                {(r) => (
                  <li>
                    <ChampionIcon catalog={props.catalog} slug={r().champion.slug} size={40} tip={false} />
                    <button type="button" class="name" onClick={() => props.onOpen(r().champion.slug)}>
                      {r().champion.name}
                    </button>
                    <span class="why">
                      {r().rate !== null ? `Win rate in ${mode()}` : known() ? "Too few games this patch" : ""}
                      <Show when={better(r())}>
                        <span class="tag">Wins more than {mine()?.name}</span>
                      </Show>
                    </span>
                    <Show when={r().rate}>{(won) => <b class="rate">{percent(won())}</b>}</Show>
                  </li>
                )}
              </For>
            </ol>
          </section>
        </Show>
        <Show when={props.part === "teams" && teamRate(yours())}>
          {(mineRate) => (
            <section class="draft-help mode-teams" aria-label="How the teams stand">
              <h3>How the teams stand</h3>
              <div class="thirds">
                <span class="third">
                  <b>Your team</b>
                  <span>{percent(mineRate())}</span>
                </span>
                <Show when={teamRate(theirs())}>
                  {(theirRate) => (
                    <span class="third">
                      <b>Their team</b>
                      <span>{percent(theirRate())}</span>
                    </span>
                  )}
                </Show>
              </div>
              <p class="meta">The average {mode()} win rate of the champions shown, this patch.</p>
            </section>
          )}
        </Show>
        <Show when={props.part === "teams" && comp().lines.length > 0}>
          <section class="draft-help">
            <h3>Team shapes</h3>
            <ul class="comp-read" aria-label="Team shapes">
              <For each={comp().lines}>{(line) => <li>{line}</li>}</For>
            </ul>
          </section>
        </Show>
      </Loading>
    </Errored>
  );
}
