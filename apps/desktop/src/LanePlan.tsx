import { createMemo, Errored, For, Loading, Show } from "solid-js";
import { fetchBenchmark, fetchMatchups } from "./api";
import { championBySlug } from "./catalog";
import { clock, percent, whole } from "./format";
import { ChampionIcon, ItemIcon } from "./GameIcons";
import { lane } from "./lane";
import { OpponentNotes } from "./OpponentNotes";
import { Skeleton } from "./States";
import type { Benchmark, Catalog, LaneOpponent, LivePlayer, LiveView, RankFilter, Spread } from "./types";

/** One thing both champions usually reach, side by side. */
interface Row {
  label: string;
  mine: number | undefined;
  theirs: number | undefined;
  /** How the number is written. */
  show: (n: number) => string;
  /** Whether the smaller number is the better one, as an earlier item is. */
  less?: boolean;
  /** Seconds into the game it is about, for a time that can have passed. */
  time?: boolean;
}

const at = (minute: number, spread: Spread[] | undefined) => spread?.[minute - 1]?.mid;

/** What both champions usually have at 10:00 and when each finishes its first two items. */
function usual(mine: Benchmark | null, theirs: Benchmark | null): Row[] {
  const rounded = (n: number) => whole(n);
  const rows: Row[] = [
    { label: "CS at 10:00", mine: at(10, mine?.cs), theirs: at(10, theirs?.cs), show: rounded },
    { label: "Gold at 10:00", mine: at(10, mine?.gold), theirs: at(10, theirs?.gold), show: rounded },
    {
      label: "First item",
      mine: mine?.core_item_times[0]?.mid,
      theirs: theirs?.core_item_times[0]?.mid,
      show: clock,
      less: true,
      time: true,
    },
    {
      label: "Second item",
      mine: mine?.core_item_times[1]?.mid,
      theirs: theirs?.core_item_times[1]?.mid,
      show: clock,
      less: true,
      time: true,
    },
  ];
  return rows.filter((row) => row.mine !== undefined || row.theirs !== undefined);
}

/** Both players' numbers on the scoreboard now. */
function now(me: LiveView["score"], them: LaneOpponent): Row[] {
  const plain = (n: number) => String(n);
  // Kills and assists for each death, as the scoreboard's own column sorts by.
  const kda = (p: { kills: number; deaths: number; assists: number }) => (p.kills + p.assists) / Math.max(1, p.deaths);
  return [
    { label: "Level", mine: me.level, theirs: them.level, show: plain },
    { label: "CS", mine: me.cs, theirs: them.cs, show: plain },
    {
      label: "K / D / A",
      mine: kda(me),
      theirs: kda(them),
      show: (n) =>
        n === kda(me)
          ? `${me.kills} / ${me.deaths} / ${me.assists}`
          : `${them.kills} / ${them.deaths} / ${them.assists}`,
    },
  ];
}

/** Which side a row leans to: the one a twentieth or more ahead, as weight marks it. */
function lean(row: Row): "mine" | "theirs" | null {
  if (row.mine === undefined || row.theirs === undefined) return null;
  const [better, worse] = row.less ? [row.theirs, row.mine] : [row.mine, row.theirs];
  if (Math.abs(better - worse) < 0.05 * Math.max(better, worse)) return null;
  return better > worse ? "mine" : "theirs";
}

/**
 * The player's lane, shown from the loading screen: both champions face to face with how the lane
 * goes between them this patch, what each usually has at 10:00 and when each finishes its first
 * two items, the better of the two in bold, then the player's own record and notes against the
 * opponent. In a running game it opens on both players' numbers now, with the finished items the
 * opponent holds; `at`, seconds into it, strikes an item time that has passed.
 */
export function LanePlan(props: {
  players: LivePlayer[];
  catalog: Catalog;
  rank: RankFilter;
  onOpen: (slug: string) => void;
  at?: number | null;
  /** The player's numbers and the opponent's on the scoreboard, in a running game. */
  now?: { me: LiveView["score"]; them: LaneOpponent } | null;
  version?: string;
}) {
  const pair = () => lane(props.players);
  return (
    <Show when={pair()}>
      {(p) => {
        const role = () => p().me.position ?? "MIDDLE";
        const champion = (slug: string) => championBySlug(props.catalog, slug);
        const name = (slug: string) => champion(slug)?.name ?? slug;
        const mine = createMemo(() => fetchBenchmark(p().me.champion, role(), props.rank).catch(() => null));
        const theirs = createMemo(() => fetchBenchmark(p().opponent.champion, role(), props.rank).catch(() => null));
        const matchup = createMemo(async () => {
          const id = champion(p().me.champion)?.id;
          const opponent = champion(p().opponent.champion)?.id;
          if (id === undefined || opponent === undefined) return null;
          const all = await fetchMatchups([id], role(), props.rank).catch(() => []);
          return all[0]?.opponents.find((o) => o.opponent === opponent) ?? null;
        });
        const past = (row: Row, n: number | undefined) =>
          row.time === true && n !== undefined && props.at !== null && props.at !== undefined && props.at >= n;
        return (
          <section class="lane-plan" aria-label="Lane plan">
            <h3>Your lane</h3>
            <div class="lane-versus">
              <span class="lane-side you">
                <ChampionIcon catalog={props.catalog} slug={p().me.champion} skin={p().me.skin} size={40} decorative />
                <b>{name(p().me.champion)}</b>
              </span>
              <button type="button" class="link lane-side them" onClick={() => props.onOpen(p().opponent.champion)}>
                <b>{name(p().opponent.champion)}</b>
                <ChampionIcon
                  catalog={props.catalog}
                  slug={p().opponent.champion}
                  skin={p().opponent.skin}
                  size={40}
                  decorative
                />
              </button>
            </div>
            <Errored fallback={null}>
              <Loading fallback={<Skeleton label="Reading the matchup…" rows={3} height={32} />}>
                <Show when={matchup()}>
                  {(m) => {
                    const rate = () => m().wins / m().games;
                    return (
                      <div class="lane-rate" role="img" aria-label={`Lane win rate ${percent(rate())}`}>
                        <b class="you">{percent(rate())}</b>
                        <span class="bar" aria-hidden="true">
                          <i class="you" style={{ width: `${rate() * 100}%` }} />
                          <i class="them" style={{ width: `${(1 - rate()) * 100}%` }} />
                        </span>
                        <b class="them">{percent(1 - rate())}</b>
                        <span class="label">Wins the lane</span>
                      </div>
                    );
                  }}
                </Show>
                <Show when={props.now}>
                  {(n) => (
                    <>
                      <table class="forecast-table lane-usual" aria-label="Both of you now">
                        <thead>
                          <tr>
                            <th scope="col">Now</th>
                            <th scope="col">You</th>
                            <th scope="col">{name(p().opponent.champion)}</th>
                          </tr>
                        </thead>
                        <tbody>
                          <For each={now(n().me, n().them)} keyed={(row) => row.label}>
                            {(row) => (
                              <tr>
                                <th scope="row">{row().label}</th>
                                <td class={{ more: lean(row()) === "mine" }}>{row().show(row().mine as number)}</td>
                                <td class={{ more: lean(row()) === "theirs" }}>{row().show(row().theirs as number)}</td>
                              </tr>
                            )}
                          </For>
                        </tbody>
                      </table>
                      <Show when={n().them.items.length > 0}>
                        <p class="lane-items">
                          <span class="label">{name(p().opponent.champion)} has</span>
                          <For each={n().them.items} keyed={false}>
                            {(item) => (
                              <ItemIcon item={item()} version={props.version ?? props.catalog.version} size={28} />
                            )}
                          </For>
                        </p>
                      </Show>
                    </>
                  )}
                </Show>
                <Show when={usual(mine(), theirs()).length > 0}>
                  <table class="forecast-table lane-usual" aria-label="What each usually has">
                    <thead>
                      <tr>
                        <th scope="col">Usually</th>
                        <th scope="col">{name(p().me.champion)}</th>
                        <th scope="col">{name(p().opponent.champion)}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <For each={usual(mine(), theirs())} keyed={(row) => row.label}>
                        {(row) => (
                          <tr>
                            <th scope="row">{row().label}</th>
                            <td class={{ more: lean(row()) === "mine", past: past(row(), row().mine) }}>
                              {row().mine === undefined ? "–" : row().show(row().mine as number)}
                            </td>
                            <td class={{ more: lean(row()) === "theirs", past: past(row(), row().theirs) }}>
                              {row().theirs === undefined ? "–" : row().show(row().theirs as number)}
                            </td>
                          </tr>
                        )}
                      </For>
                    </tbody>
                  </table>
                </Show>
              </Loading>
            </Errored>
            <OpponentNotes opponent={p().opponent.champion} name={name} />
          </section>
        );
      }}
    </Show>
  );
}
