import { createEffect, createMemo, createSignal, Errored, For, Loading, Show } from "solid-js";
import { fetchGames, fetchMatchups, fetchMyBans, fetchMyChampions, hoverChampion } from "./api";
import { championById, championBySlug, championName } from "./catalog";
import { championSplit, champions, type Damage, damageOf, mostly, readComp, teamSplit } from "./comp";
import { DamageSplit } from "./DamageSplit";
import {
  APART,
  type Ban,
  banSuggestions,
  type DraftRecord,
  likelyOpponent,
  MIN_PAIR_GAMES,
  MIN_ROLE_GAMES,
  myRole,
  readPick,
  type Suggestion,
  suggest,
} from "./draft";
import { Forecast } from "./Forecast";
import { percent } from "./format";
import { ChampionIcon } from "./GameIcons";
import type { Drafted } from "./lengths";
import { OpponentNotes } from "./OpponentNotes";
import { Empty, Skeleton } from "./States";
import { tip } from "./Tooltip";
import { ROLE_LABEL } from "./tier";
import type {
  Catalog,
  ChampionId,
  ChampionSummary,
  ChampSelect,
  ChampSelectPlayer,
  GameRecord,
  Matchups,
  RankFilter,
  Role,
  StatsSnapshot,
} from "./types";

/** The champions a team shows in the draft, with the lanes the draft names. */
const drafted = (players: ChampSelectPlayer[]): Drafted[] =>
  players.flatMap((p) => (p.champion === null ? [] : [{ champion: p.champion, role: p.position }]));

interface Props {
  select: ChampSelect;
  catalog: Catalog;
  snapshot: StatsSnapshot;
  rank: RankFilter;
  onOpen: (slug: string) => void;
}

/**
 * Shows the champion in the client's champion select as the player's ban or pick, hovered for them
 * to lock in themself. Without a client, or a ban or pick left to show it on, opens its page.
 */
const hover = (kind: "ban" | "pick", id: ChampionId, open: () => void) =>
  void hoverChampion(kind, id).then(
    (shown) => shown || open(),
    () => open(),
  );

/**
 * Bans while the player bans: their usual ones, the lane opponents they lose to, the ones the
 * champion they plan to play wins the least against, then the lane's strongest. A click hovers the
 * ban in the client; locking it in stays the player's.
 */
export function BanHelp(props: Props) {
  const role = () => myRole(props.select);
  const champion = (id: ChampionId | null) => championById(props.catalog, id);
  const banning = () => props.select.phase === "PLANNING" || props.select.allies.find((p) => p.is_me)?.acting === "ban";
  // The player's own bans and games: read once, the bans standing on the lane's numbers until they answer.
  const [banned, setBanned] = createSignal<ChampionId[]>([]);
  const [games, setGames] = createSignal<GameRecord[]>([]);
  fetchMyBans().then(setBanned, () => {});
  fetchGames().then(setGames, () => {});
  // The lane records of the champion they show as their plan, asked again when the plan changes.
  const [planned, setPlanned] = createSignal<Matchups | null>(null);
  createEffect(
    () => ({ mine: props.select.allies.find((p) => p.is_me)?.champion ?? null, role: role(), rank: props.rank }),
    ({ mine, role, rank }) => {
      if (mine === null || role === null) return void setPlanned(null);
      fetchMatchups([mine], role, rank).then(
        (all) => setPlanned(all[0] ?? null),
        () => setPlanned(null),
      );
    },
  );
  /** Their finished games in this lane, by the lane opponent. */
  const against = () =>
    games().flatMap((g) => {
      const theirs = championBySlug(props.catalog, g.opponent);
      return g.role === role() && g.won !== null && theirs ? [{ champion: theirs.id, won: g.won }] : [];
    });
  const bans = () =>
    banning() ? banSuggestions(props.select, props.snapshot, { banned: banned(), against: against() }, planned()) : [];
  const lane = () => {
    const r = role();
    return r ? ROLE_LABEL[r] : "";
  };
  /** The champion's win rate in the lane this patch, on enough games to tell. */
  const inLane = (id: ChampionId) => {
    const row = props.snapshot.rows.find((r) => r.champion === id && r.role === role());
    return row && row.games >= MIN_ROLE_GAMES ? percent(row.wins / row.games) : NONE;
  };
  /** The player's finished games against the champion in this lane. */
  const record = (id: ChampionId) => {
    const met = against().filter((g) => g.champion === id);
    const wins = met.filter((g) => g.won).length;
    return `${wins}W ${met.length - wins}L`;
  };
  /** The planned pick's win rate against the champion in lane, on enough games to tell. */
  const planFaces = (id: ChampionId) => {
    const faced = planned()?.opponents.find((m) => m.opponent === id);
    return faced && faced.games >= MIN_PAIR_GAMES ? percent(faced.wins / faced.games) : NONE;
  };
  const mine = () => champion(planned()?.champion ?? null)?.name ?? "Your pick";
  /** Why a ban is named, in words: the numbers behind it stand in the same places on every ban. */
  const why = (ban: Ban) => {
    const r = ban.reason;
    if (r.kind === "usual") return "Your usual ban";
    if (r.kind === "record") return "Beats you in lane";
    if (r.kind === "counter") return `Hard for ${champion(r.mine)?.name ?? "your pick"}`;
    return inLane(ban.champion) === NONE ? `Banned often as ${lane()}` : `Strong as ${lane()}`;
  };
  /** What stands under every ban: the player's own games against it, and their planned pick's win rate against it. */
  const also = (id: ChampionId, name: string) => [
    { label: `You vs ${name}`, value: record(id) },
    { label: `${mine()} vs ${name}`, value: planFaces(id) },
  ];

  return (
    <Show when={role()}>
      {(r) => (
        <Show when={bans().length > 0}>
          <section class="draft-help picks" aria-label="Bans for you">
            <header class="help-head">
              <h3>Bans for you</h3>
              <span class="label">{ROLE_LABEL[r()]}</span>
            </header>
            <ol class="suggestions" aria-label="Bans to consider">
              <For each={bans()} keyed={(ban) => ban.champion}>
                {(ban) => (
                  <Show when={champion(ban().champion)}>
                    {(c) => (
                      <li>
                        <ChampionIcon catalog={props.catalog} slug={c().slug} size={40} decorative />
                        <button
                          type="button"
                          class="name"
                          ref={tip(() => `Hover ${c().name} as your ban`)}
                          onClick={() => hover("ban", c().id, () => props.onOpen(c().slug))}
                        >
                          {c().name}
                        </button>
                        <span class="why">{why(ban())}</span>
                        <b class="rate">
                          {inLane(c().id)} <small>As {lane()}</small>
                        </b>
                        <span class="also">
                          <For each={also(c().id, c().name)} keyed={(more) => more.label}>
                            {(more) => (
                              <span>
                                <small>{more().label}</small> <b>{more().value}</b>
                              </span>
                            )}
                          </For>
                        </span>
                      </li>
                    )}
                  </Show>
                )}
              </For>
            </ol>
          </section>
        </Show>
      )}
    </Show>
  );
}

/**
 * Help through the draft, each part its own panel: up to three picks from the champions they play
 * until they lock one in, how the champion they show fares against and with the champions of this
 * draft, their notes against the likely lane opponent, the clock, and the shape of both teams.
 * Champion select shows it in two parts: the `picks` over the build, the `read` under the teams.
 * A click hovers the pick in the client; locking it in stays the player's, and everything comes
 * from what champion select already shows and their own games.
 */
export function DraftHelp(props: Props & { part?: "picks" | "read" }) {
  const role = () => myRole(props.select);
  const locked = () => props.select.allies.find((p) => p.is_me)?.pick === "locked";
  const champion = (id: ChampionId | null) => championById(props.catalog, id);
  const opponent = () => {
    const r = role();
    return r ? champion(likelyOpponent(props.select, r, props.snapshot)) : undefined;
  };
  const mine = () => champion(props.select.allies.find((p) => p.is_me)?.champion ?? null);
  // The team without the player's own pick, so a pick can be told to balance it.
  const mates = () => props.select.allies.filter((p) => !p.is_me);
  const splits = () => ({
    mine: teamSplit(drafted(mates()), props.snapshot),
    theirs: teamSplit(drafted(props.select.enemies), props.snapshot),
  });
  const comp = () =>
    readComp(
      champions(
        mates().map((p) => p.champion),
        props.catalog.champions,
      ),
      champions(
        props.select.enemies.map((p) => p.champion),
        props.catalog.champions,
      ),
      splits(),
    );
  return (
    <Show when={role()}>
      {(r) => (
        <>
          <Show when={props.part !== "read" && !locked()}>
            <Picks {...props} role={r()} missing={comp().missing} />
          </Show>
          <Show when={props.part !== "picks"}>
            <Show when={mine()}>{(c) => <YourPick {...props} role={r()} mine={c()} />}</Show>
            <Show when={opponent()}>
              {(o) => <OpponentNotes opponent={o().slug} name={(slug) => championName(props.catalog, slug)} />}
            </Show>
            <Forecast
              allies={drafted(props.select.allies)}
              enemies={drafted(props.select.enemies)}
              snapshot={props.snapshot}
              catalog={props.catalog}
            />
            <Show when={comp().lines.length > 0 || splits().mine || splits().theirs}>
              <section class="draft-help">
                <h3>Team shapes</h3>
                <Show when={splits().mine}>{(s) => <DamageSplit label="Your team's damage" split={s()} />}</Show>
                <Show when={splits().theirs}>{(s) => <DamageSplit label="Their damage" split={s()} />}</Show>
                <Show when={comp().lines.length > 0}>
                  <ul class="comp-read" aria-label="Team shapes">
                    <For each={comp().lines}>{(line) => <li>{line}</li>}</For>
                  </ul>
                </Show>
              </section>
            </Show>
          </Show>
        </>
      )}
    </Show>
  );
}

/** How many records stand under a pick. */
const FACTS = 4;
/** What stands where a number is not known, so every ban and pick has the same parts. */
const NONE = "—";

/**
 * Up to three champions the player plays, best for this game first, each with the reason it stands
 * there and the win rate behind it: against an enemy the draft shows, with a teammate, against the
 * likely lane opponent, else in the player's role.
 */
function Picks(props: Props & { role: Role; missing: Damage | null }) {
  const pool = createMemo(() => fetchMyChampions().catch((): ChampionId[] => []));
  const table = createMemo(() =>
    pool().length > 0 ? fetchMatchups(pool(), props.role, props.rank).catch(() => []) : Promise.resolve([]),
  );
  const games = createMemo(() => fetchGames().catch((): GameRecord[] => []));
  /** The champions the player has played in this role, in their recorded games. */
  const played = () =>
    new Set(
      games()
        .filter((g) => g.role === props.role)
        .flatMap((g) => championBySlug(props.catalog, g.champion)?.id ?? []),
    );
  const picks = () =>
    suggest(props.select, pool(), props.snapshot, new Map(table().map((m) => [m.champion, m])), played());
  const champion = (id: ChampionId) => championById(props.catalog, id);
  /** Whether the champion deals mostly the damage the team lacks: by its damage in ranked games, else its type. */
  const balances = (c: ChampionSummary) => {
    if (props.missing === null) return false;
    const dealt = championSplit({ champion: c.id, role: props.role }, props.snapshot);
    return (dealt ? mostly(dealt) : damageOf(c)) === props.missing;
  };
  /** The player's own finished games on the champion in this role. */
  const own = (c: ChampionSummary) => {
    const mine = games().filter(
      (g) => g.role === props.role && g.won !== null && championBySlug(props.catalog, g.champion)?.id === c.id,
    );
    const wins = mine.filter((g) => g.won).length;
    return { label: "You", value: `${wins}W ${mine.length - wins}L` };
  };
  /**
   * What stands under every pick, the same from one to the next: the player's own record on it,
   * the champion's in the role where another record leads, then the draft's other records.
   */
  const also = (s: Suggestion, c: ChampionSummary) =>
    [
      own(c),
      ...(s.estimate !== null && s.reason !== null && s.reason.kind !== "role"
        ? [{ label: `As ${ROLE_LABEL[props.role]}`, value: percent(s.wins / s.games) }]
        : []),
      ...s.also.flatMap((r) =>
        r.kind === "role"
          ? []
          : [
              {
                label: `${r.kind === "synergy" ? "With" : "Vs"} ${champion(r.champion)?.name ?? "them"}`,
                value: percent(r.wins / r.games),
              },
            ],
      ),
    ].slice(0, FACTS);
  const rate = (s: Suggestion) => {
    const known = why(s).rate;
    return known === null ? NONE : percent(known);
  };
  const why = (s: Suggestion): { label: string; rate: number | null } => {
    if (s.estimate === null) return { label: "No win rate yet this patch", rate: null };
    const r = s.reason;
    if (r === null) return { label: "No win rate yet this patch", rate: null };
    if (r.kind === "role") return { label: `Win rate as ${ROLE_LABEL[props.role]}`, rate: r.wins / r.games };
    const other = champion(r.champion)?.name;
    return {
      label: r.kind === "synergy" ? `Win rate with ${other ?? "them"}` : `Win rate vs ${other ?? "them"}`,
      rate: r.wins / r.games,
    };
  };

  return (
    <section class="draft-help picks" aria-label="Picks for you">
      <header class="help-head">
        <h3>Picks for you</h3>
        <span class="label">{ROLE_LABEL[props.role]}</span>
      </header>
      <Errored fallback={<p class="meta">Could not read your champions.</p>}>
        <Loading fallback={<Skeleton label="Reading your champions…" rows={3} height={48} />}>
          <Show
            when={pool().length > 0}
            fallback={<Empty title="No champions of yours yet">Play a few games and your picks show up here.</Empty>}
          >
            <Show
              when={picks().length > 0}
              fallback={
                <p class="meta">None of your recent champions fits {ROLE_LABEL[props.role]} and is still free.</p>
              }
            >
              <ol class="suggestions">
                <For each={picks()} keyed={(s) => s.champion}>
                  {(s) => (
                    <Show when={champion(s().champion)}>
                      {(c) => (
                        <li>
                          <ChampionIcon catalog={props.catalog} slug={c().slug} size={40} decorative />
                          <button
                            type="button"
                            class="name"
                            ref={tip(() => `Hover ${c().name} as your pick`)}
                            onClick={() => hover("pick", c().id, () => props.onOpen(c().slug))}
                          >
                            {c().name}
                          </button>
                          <span class="why">
                            {why(s()).label}
                            <Show when={balances(c())}>
                              <span class="tag">Balances your damage</span>
                            </Show>
                          </span>
                          <b class="rate">{rate(s())}</b>
                          <span class="also">
                            <For each={also(s(), c())} keyed={(more) => more.label}>
                              {(more) => (
                                <span>
                                  <small>{more().label}</small> <b>{more().value}</b>
                                </span>
                              )}
                            </For>
                          </span>
                        </li>
                      )}
                    </Show>
                  )}
                </For>
              </ol>
            </Show>
          </Show>
        </Loading>
      </Errored>
    </section>
  );
}

/** A win rate's distance from the usual one, in points with its sign. */
const points = (edge: number) => {
  const shown = (Math.abs(edge) * 100).toFixed(1);
  return shown === "0.0" ? shown : `${edge > 0 ? "+" : "−"}${shown}`;
};

/**
 * The champion the player shows, read against this draft: its win rate in ranked games this patch
 * against each enemy shown and with each teammate shown, beside how far that is from its usual one
 * in the role. One sentence names the enemy it wins the least against and the teammate it wins the
 * most with. Absent until a record of the draft rests on enough games.
 */
function YourPick(props: Props & { role: Role; mine: ChampionSummary }) {
  const records = createMemo(() =>
    fetchMatchups([props.mine.id], props.role, props.rank).then(
      (all): Matchups | null => all[0] ?? null,
      () => null,
    ),
  );
  const read = () => readPick(props.select, props.role, props.snapshot, props.mine.id, records());
  const name = (id: ChampionId) => championById(props.catalog, id)?.name ?? "";
  const headline = () => {
    const { hardest, best } = read();
    const parts = [
      ...(hardest === null ? [] : [`least against ${name(hardest)}`]),
      ...(best === null ? [] : [`most with ${name(best)}`]),
    ];
    return parts.length > 0 ? `${props.mine.name} wins ${parts.join(" and ")}.` : null;
  };
  const Row = (at: { r: DraftRecord }) => (
    <tr>
      <th scope="row">
        <Show when={championById(props.catalog, at.r.champion)}>
          {(c) => <ChampionIcon catalog={props.catalog} slug={c().slug} size={24} decorative tip={false} />}
        </Show>
        <span>
          <span class="dim">{at.r.side === "enemy" ? "Against" : "With"}</span> {name(at.r.champion)}
          <Show when={at.r.lane}>
            <span class="in-lane">Your lane</span>
          </Show>
        </span>
      </th>
      <td class="rate">{percent(at.r.wins / at.r.games)}</td>
      <Show when={at.r.edge !== null}>
        <td class={{ more: Math.abs(at.r.edge ?? 0) >= APART }}>{points(at.r.edge ?? 0)}</td>
      </Show>
    </tr>
  );
  return (
    <Errored fallback={null}>
      <Loading fallback={null}>
        <Show when={read().records.length > 0}>
          <section class="draft-help your-pick" aria-label={`${props.mine.name} in this draft`}>
            <header class="help-head">
              <h3>{props.mine.name} in this draft</h3>
              <Show when={read().usual}>
                {(usual) => (
                  <span class="label">
                    Wins {percent(usual())} as {ROLE_LABEL[props.role]}
                  </span>
                )}
              </Show>
            </header>
            <Show when={headline()}>{(line) => <p class="forecast-head">{line()}</p>}</Show>
            <table class="forecast-table pick-read">
              <thead>
                <tr>
                  <th scope="col">In games</th>
                  <th scope="col">It wins</th>
                  <Show when={read().usual !== null}>
                    <th scope="col">To its usual</th>
                  </Show>
                </tr>
              </thead>
              <tbody>
                <For each={read().records} keyed={(r) => `${r.side}-${r.champion}`}>
                  {(r) => <Row r={r()} />}
                </For>
              </tbody>
            </table>
          </section>
        </Show>
      </Loading>
    </Errored>
  );
}
