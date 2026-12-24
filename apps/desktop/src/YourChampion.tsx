import { createMemo, createSignal, Errored, For, Loading, Show } from "solid-js";
import { fetchBenchmark, fetchProfile } from "./api";
import { championName } from "./catalog";
import { preciseClock } from "./clear";
import { rateText } from "./curves";
import { clock, percent, whole } from "./format";
import { ChampionIcon } from "./GameIcons";
import { Icon } from "./icons";
import { LineChart } from "./LineChart";
import { PlayerSearch } from "./PlayerSearch";
import { facts, farm, fromMatches, fromRecords, mostPlayedRole, type Played, summary } from "./played";
import { ago } from "./profile";
import { Empty, failed, Skeleton } from "./States";
import type { Catalog, ChampionSummary, GameRecord, RankFilter, Region, Role } from "./types";

/** The champion the section is about. */
type Champion = Pick<ChampionSummary, "id" | "slug" | "name">;

/** Games listed under the numbers. */
const LISTED = 6;
const CHART = { width: 300, height: 72 };

const one = (n: number) => n.toFixed(1);

/** One number of the section as a cell: its label over the number. */
function Third(props: { label: string; value: string | null; unit?: string }) {
  return (
    <Show when={props.value}>
      {(value) => (
        <li class="stat">
          <b>{props.label}</b>
          <span>
            {value()}
            <Show when={props.unit}>{(unit) => <small> {unit()}</small>}</Show>
          </span>
        </li>
      )}
    </Show>
  );
}

/**
 * What a player's games on a champion add up to: their record, score and farm, how their win rate
 * moved, a jungler's first clears, the lane opponents they met most, what stands out, and the
 * latest games. `others` are the player's games on every other champion, to set this one beside.
 */
function Numbers(props: {
  played: Played[];
  champion: Champion;
  catalog: Catalog;
  rank: RankFilter;
  others?: GameRecord[];
  now: number;
  /** The role the page shows the champion in. */
  role?: Role | null;
  onOpen?: (slug: string) => void;
  /** Opens one of the listed games, by when it ended; without it the games are only listed. */
  onOpenGame?: (endedAt: number) => void;
}) {
  const all = createMemo(() => summary(props.played));
  const role = () => mostPlayedRole(props.played);
  const benchmark = createMemo(() => {
    const lane = role();
    return lane ? fetchBenchmark(props.champion.slug, lane, props.rank) : null;
  });
  const farmed = () => farm(props.played, role(), benchmark());
  const told = () => facts(props.played, props.champion.name, props.others);
  const name = (slug: string) => championName(props.catalog, slug);
  // A champion played in the jungle and elsewhere shows its clears under the jungle alone.
  const jungle = () => props.role == null || props.role === "JUNGLE";
  const clears = () => {
    const c = all().clears;
    return jungle() && c && c.times.length > 0 ? c : null;
  };
  return (
    <Loading fallback={<Skeleton label="Loading…" rows={2} height={160} />}>
      <ul class="played-stats" aria-label="Numbers">
        <Show when={all().record}>
          {(r) => (
            <li class="stat">
              <b>Record</b>
              <span>
                {r().won} <small>Won</small> {r().lost} <small>Lost</small>
              </span>
              <span class={r().rate >= 0.5 ? "good" : "bad"}>{percent(r().rate)}</span>
            </li>
          )}
        </Show>
        <Show when={all().score}>
          {(s) => (
            <li class="stat">
              <b>K / D / A</b>
              <span>
                {one(s().kills)} / {one(s().deaths)} / {one(s().assists)}
              </span>
              <span>
                {s().deaths === 0 ? "Perfect" : one((s().kills + s().assists) / s().deaths)} <small>KDA</small>
              </span>
            </li>
          )}
        </Show>
        <Show
          when={farmed()}
          fallback={<Third label="CS a minute" value={all().cs === null ? null : one(all().cs ?? 0)} />}
        >
          {(f) => (
            <li class="stat">
              <b>CS a minute</b>
              <span class={["you", f().standing]}>
                {one(f().you)}
                <Show when={f().standing !== "even"}>
                  <span role="img" aria-label={f().standing === "ahead" ? "Ahead" : "Behind"}>
                    <Icon name={f().standing === "ahead" ? "up" : "down"} size={14} />
                  </span>
                </Show>
              </span>
              <span>
                <small>Usual</small> {one(f().usual)}
              </span>
            </li>
          )}
        </Show>
        <Third label="Gold a minute" value={all().gold === null ? null : whole(all().gold ?? 0)} />
        <Third label="Damage a minute" value={all().damage === null ? null : whole(all().damage ?? 0)} />
        <Third label="Vision" value={all().vision === null ? null : one(all().vision ?? 0)} unit="a game" />
      </ul>

      <Show when={all().rates.length > 1 || clears()}>
        <div class="played-charts">
          <Show when={all().rates.length > 1}>
            <figure class="pace-track">
              <figcaption class="pace-now">
                <span class="third">
                  <b>Win rate</b>
                  <span>{percent(all().rates.at(-1) ?? 0)}</span>
                </span>
                <span class="dim expected">50%</span>
              </figcaption>
              <LineChart
                class="pace-lines"
                width={CHART.width}
                height={CHART.height}
                stretch
                pad={4}
                lines={[{ class: "you", points: all().rates.map((rate, i) => [i, rate] as const) }]}
                rules={[{ class: "half", y: 0.5 }]}
                says={(i) => `${rateText(all().rates[i] ?? 0)} · ${ago(all().rateAts[i] ?? props.now, props.now)}`}
              />
            </figure>
          </Show>
          <Show when={clears()}>
            {(c) => (
              <figure class="pace-track">
                <figcaption class="pace-now">
                  <span class="third">
                    <b>First clear</b>
                    <span>{preciseClock(c().latest)}</span>
                  </span>
                  <span class="third">
                    <b>Fastest</b>
                    <span>{preciseClock(c().fastest)}</span>
                  </span>
                  <Show when={c().times.length > 1}>
                    <span class="dim expected">Usual {preciseClock(c().usual)}</span>
                  </Show>
                </figcaption>
                <Show when={c().times.length > 1}>
                  <LineChart
                    class="pace-lines"
                    width={CHART.width}
                    height={CHART.height}
                    stretch
                    pad={4}
                    lines={[{ class: "you", points: c().times.map((time, i) => [i, -time] as const) }]}
                    rules={[{ class: "half", y: -c().usual }]}
                    says={(i) => `${preciseClock(c().times[i] ?? 0)} · ${ago(c().ats[i] ?? props.now, props.now)}`}
                  />
                </Show>
              </figure>
            )}
          </Show>
        </div>
      </Show>

      <Show when={told().length > 0}>
        <ul class="played-facts">
          <For each={told()}>{(fact) => <li>{fact}</li>}</For>
        </ul>
      </Show>

      <div class="played-lists">
        <Show when={all().opponents.length > 0}>
          <section aria-labelledby="played-opponents">
            <h4 id="played-opponents">Lane opponents</h4>
            <ul class="played-rows faced">
              <For each={all().opponents}>
                {(o) => (
                  <li>
                    <button type="button" class="link pick" onClick={() => props.onOpen?.(o.slug)}>
                      <ChampionIcon catalog={props.catalog} slug={o.slug} size={28} decorative />
                      {name(o.slug)}
                    </button>
                    <span class="score">
                      {o.won} <small>Won</small> {o.lost} <small>Lost</small>
                    </span>
                    <span class={["rate", o.won >= o.lost ? "good" : "bad"]}>{percent(o.won / (o.won + o.lost))}</span>
                  </li>
                )}
              </For>
            </ul>
          </section>
        </Show>
        <section aria-labelledby="played-latest">
          <h4 id="played-latest">Latest games</h4>
          <ul class={["played-rows", "games", { cleared: clears() !== null }]}>
            <For each={props.played.slice(0, LISTED)}>
              {(g) => {
                const row = (
                  <>
                    <span
                      class={["result", g.won === null ? undefined : g.won ? "win" : "loss"]}
                      role="img"
                      aria-label={g.won === null ? "No result" : g.won ? "Victory" : "Defeat"}
                    >
                      {g.won === null ? "–" : g.won ? "W" : "L"}
                    </span>
                    {/* Every row has every cell, so the columns line up down the list. */}
                    <span class="score">
                      <Show when={g.score}>
                        {(s) => (
                          <>
                            {s().kills} / {s().deaths} / {s().assists}
                          </>
                        )}
                      </Show>
                    </span>
                    <span class="score">
                      <Show when={g.cs !== null}>
                        {g.cs} <small>CS</small>
                      </Show>
                    </span>
                    <Show when={clears()}>
                      <span class="score">
                        <Show when={g.clear}>
                          {(clear) => (
                            <>
                              {preciseClock(clear())} <small>Clear</small>
                            </>
                          )}
                        </Show>
                      </span>
                    </Show>
                    <span class="dim against">
                      <Show when={g.opponent}>{(slug) => <>vs {name(slug())}</>}</Show>
                    </span>
                    <span class="dim when">
                      {clock(g.seconds)} · {ago(g.at, props.now)}
                    </span>
                  </>
                );
                return (
                  <li>
                    <Show when={props.onOpenGame} fallback={row}>
                      {(open) => (
                        <button type="button" class="game" onClick={() => open()(g.at)}>
                          {row}
                        </button>
                      )}
                    </Show>
                  </li>
                );
              }}
            </For>
          </ul>
        </section>
      </div>
    </Loading>
  );
}

/** Another player's games on the champion, from Riot's record of them. */
function Theirs(props: {
  region: Region;
  riotId: string;
  champion: Champion;
  catalog: Catalog;
  rank: RankFilter;
  now: number;
  onOpen?: (slug: string) => void;
}) {
  const profile = createMemo(() => fetchProfile(props.region, props.riotId));
  const played = () => fromMatches(profile().matches, props.champion.id);
  return (
    <Errored fallback={failed("Could not find this player.")}>
      <Loading fallback={<Skeleton label="Loading…" rows={2} height={160} />}>
        <Show when={played().length > 0} fallback={<Empty title={`No recent games on ${props.champion.name}`} />}>
          <Numbers
            played={played()}
            champion={props.champion}
            catalog={props.catalog}
            rank={props.rank}
            now={props.now}
            onOpen={props.onOpen}
          />
        </Show>
      </Loading>
    </Errored>
  );
}

/**
 * The player's own games on a champion, on its page: what they add up to and how they went. The
 * field beside the heading looks at another player's games on the champion instead, and You comes back.
 */
export function YourChampion(props: {
  champion: Champion;
  catalog: Catalog;
  rank: RankFilter;
  /** The player's recorded games, on every champion, newest first. */
  games: GameRecord[];
  /** The region another player is looked for on until one is picked. */
  region: Region;
  now?: () => number;
  /** The role the page shows the champion in: a jungler's clears show under the jungle alone. */
  role?: Role | null;
  onOpen?: (slug: string) => void;
  /** Opens one of the player's own games, by when it ended. */
  onOpenGame?: (endedAt: number) => void;
}) {
  const [other, setOther] = createSignal<{ region: Region; riotId: string } | null>(null);
  const now = () => (props.now ?? Date.now)();
  const mine = createMemo(() => fromRecords(props.games, props.champion.slug));
  const others = () => props.games.filter((g) => g.champion !== props.champion.slug);
  const shown = () => other()?.riotId.split("#")[0];
  return (
    <section class="your-champion" aria-label={`Games on ${props.champion.name}`}>
      <header>
        <h3>
          <Show when={shown()} fallback="Your">
            {(who) => <>{who()}’s</>}
          </Show>{" "}
          {props.champion.name}
        </h3>
        <div class="who">
          <Show when={other()}>
            <fieldset class="segmented" aria-label="Whose games">
              <button type="button" aria-pressed="false" onClick={() => setOther(null)}>
                You
              </button>
              <button type="button" aria-pressed="true">
                {shown()}
              </button>
            </fieldset>
          </Show>
          <PlayerSearch
            label="Look at another player"
            region={props.region}
            onFind={(region, riotId) => setOther({ region, riotId })}
          />
        </div>
      </header>
      <Show
        when={other()}
        keyed
        fallback={
          <Show
            when={mine().length > 0}
            fallback={
              <Empty title={`No games on ${props.champion.name} yet`}>Play it and your numbers show here.</Empty>
            }
          >
            <Numbers
              played={mine()}
              champion={props.champion}
              catalog={props.catalog}
              rank={props.rank}
              others={others()}
              now={now()}
              role={props.role}
              onOpen={props.onOpen}
              onOpenGame={props.onOpenGame}
            />
          </Show>
        }
      >
        {(who) => (
          <Theirs
            region={who.region}
            riotId={who.riotId}
            champion={props.champion}
            catalog={props.catalog}
            rank={props.rank}
            now={now()}
            onOpen={props.onOpen}
          />
        )}
      </Show>
    </section>
  );
}
