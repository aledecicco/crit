import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, Errored, For, Loading, Show } from "solid-js";
import { AutoTurn } from "./AutoTurn";
import { championArt, fetchDuelRunePage, fetchGoals, fetchStats, hoverChampion, importDuelRunes } from "./api";
import { BadgeRuns } from "./BadgePlates";
import { BuildPanel } from "./BuildPanel";
import type { Rarity } from "./badges";
import { ChampSelectPanel } from "./ChampSelectPanel";
import { championById, championBySlug, championName } from "./catalog";
import { teamSplit } from "./comp";
import { underConstruction } from "./construction";
import { BanHelp, DraftHelp } from "./DraftHelp";
import { DuelButton } from "./DuelButton";
import { DuelStage } from "./DuelStage";
import { followSelection, type Selection } from "./draft";
import { draftWarnings, duelOn, lockedPicks, resultText, stageText } from "./duels";
import { FirstClear } from "./FirstClear";
import { GameClock } from "./Forecast";
import { clock, perMinute } from "./format";
import { GameBuild } from "./GameBuild";
import { ChampionIcon } from "./GameIcons";
import { GameHighlights, GameReview } from "./GameReview";
import { FocusGoal } from "./GoalCard";
import { Icon } from "./icons";
import { LanePlan } from "./LanePlan";
import { LiveGamePanel } from "./LiveGamePanel";
import { LiveBoard } from "./LiveScreen";
import { big, Teams } from "./MatchDetails";
import { ModeDraft } from "./ModeDraft";
import { hasLanes, hasNumbers, MODE_LABEL } from "./modes";
import type { Seen } from "./phase";
import { type Favourites, ownSkin } from "./skins";
import { toast, toastFailure } from "./Toast";
import type { TierRow } from "./tier";
import type {
  Badge,
  Catalog,
  ChampSelect,
  ChampSelectPlayer,
  Duel,
  DuelView,
  GameMode,
  GameRecord,
  LivePlayer,
  LiveView,
  RankFilter,
  Region,
  Role,
  StatsSnapshot,
} from "./types";

/**
 * The game is loading: the stage the game will take, on the player's champion, with both teams as
 * champion select left them. Without a champion select seen, the stage alone.
 */
export function LoadingNow(props: {
  select: ChampSelect | null;
  catalog: Catalog;
  favourites: Favourites;
  /** The game loading is a duel's: the focus goal is for ranked games. */
  duel?: boolean;
}) {
  const champion = (id: number | null) => championById(props.catalog, id);
  const me = () => props.select?.allies.find((p) => p.is_me);
  const mine = () => champion(me()?.champion ?? null);
  const picked = (players: ChampSelectPlayer[]) => players.flatMap((p) => champion(p.champion) ?? []);
  const Team = (team: { label: string; players: ChampSelectPlayer[] }) => (
    <Show when={picked(team.players).length > 0}>
      <div>
        <h3>{team.label}</h3>
        <ul class="team" aria-label={team.label}>
          <For each={picked(team.players)}>
            {(c) => (
              <li class={{ me: c.id === mine()?.id }}>
                <ChampionIcon catalog={props.catalog} slug={c.slug} size={32} decorative />
                <span class="name">{c.name}</span>
              </li>
            )}
          </For>
        </ul>
      </div>
    </Show>
  );
  return (
    <article class="now loading-now">
      <section class="stage game-stage loading-stage" aria-label="Loading in">
        <Show when={mine()}>
          {(c) => (
            <img
              class="stage-art"
              src={championArt("splash", c().slug, ownSkin(props.favourites, c().slug, me()?.skin))}
              alt=""
            />
          )}
        </Show>
        <div class="stage-body">
          <Show when={mine()} fallback={<h1 class="stage-title">Loading in</h1>}>
            {(c) => (
              <>
                <span class="third on-air">
                  <b>
                    <span class="tally" aria-hidden="true" />
                    Loading in
                  </b>
                </span>
                <h1 class="stage-title">{c().name}</h1>
              </>
            )}
          </Show>
          <Show when={hasLanes(props.select?.mode) && !props.duel}>
            <FocusGoal />
          </Show>
        </div>
        <div class="loading-bar" role="status" aria-label="Loading" />
      </section>
      <Show when={props.select}>
        {(select) => (
          <div class="teams">
            <Team label="Your team" players={select().allies} />
            <Team label="Enemy team" players={select().enemies} />
          </div>
        )}
      </Show>
    </article>
  );
}

/** Champion select: both teams, the player's build ready to import, and picks from their pool. */
export function DraftNow(props: {
  select: ChampSelect;
  catalog: Catalog;
  snapshot: StatsSnapshot;
  rows: TierRow[];
  /** The player's main and second role, from their games. */
  mainRoles: Role[];
  rank: RankFilter;
  /** The player's favourite skin on each champion. */
  favourites: Favourites;
  /** The player's duels: a champion select of the duel that is on is shown as the duel's. */
  duels?: DuelView | null;
  onOpen: (slug: string) => void;
}) {
  const me = () => props.select.allies.find((p) => p.is_me);
  const duel = () => duelOn(props.duels ?? null);
  const laned = () => hasLanes(props.select.mode);
  /** The champion a ban just took from the player, until they select another. */
  const lost = createMemo<Selection>((before) => followSelection(before, props.select));
  const banned = () => championById(props.catalog, lost().banned);
  const mine = () => (banned() ? undefined : championById(props.catalog, me()?.champion ?? null));
  /**
   * The build's roles in order: the lane the client assigned, then the player's own roles the
   * champion is played in, then its other roles.
   */
  const roles = (slug: string): Role[] => {
    const own = me()?.position;
    const played = props.rows.filter((r) => r.champion.slug === slug).map((r) => r.role);
    const all = [...new Set([...(own ? [own] : []), ...props.mainRoles.filter((r) => played.includes(r)), ...played])];
    return all.length > 0 ? all : [props.mainRoles[0] ?? "MIDDLE"];
  };
  // A component, so the pick's art stands while the draft goes on around it.
  const Pick = (pick: { slug: string; skin: number | null | undefined }) => (
    <section class="my-pick" aria-label="Your pick">
      <img
        class="stage-art"
        decoding="async"
        src={championArt("splash", pick.slug, ownSkin(props.favourites, pick.slug, pick.skin))}
        alt=""
      />
      <h2>{championName(props.catalog, pick.slug)}</h2>
    </section>
  );
  return (
    <article class="now draft-now">
      {/* Two columns. The draft and what it says: both teams, then the pick read against them,
          the notes on the lane opponent, the clock and the teams' shapes. Beside it, what the
          player does: bans and picks to consider first, then the pick and its build. */}
      <div class="draft-side">
        <ChampSelectPanel
          select={props.select}
          catalog={props.catalog}
          noBans={duel() !== null}
          onOpen={props.onOpen}
        />
        <Show when={!duel() && laned()}>
          <DraftHelp
            part="read"
            select={props.select}
            catalog={props.catalog}
            snapshot={props.snapshot}
            rank={props.rank}
            onOpen={props.onOpen}
          />
        </Show>
      </div>
      <Show when={duel()}>
        {(d) => (
          <DuelDraft
            duel={d()}
            view={props.duels as DuelView}
            select={props.select}
            catalog={props.catalog}
            rank={props.rank}
            roles={roles}
            pick={Pick}
          />
        )}
      </Show>
      <Show when={!duel() && !laned()}>
        <div class="draft-center">
          <Show when={mine()}>
            {(c) => (
              <>
                <Pick slug={c().slug} skin={me()?.skin} />
                <ModeDraft select={props.select} catalog={props.catalog} part="bench" onOpen={props.onOpen} />
                <Show when={hasNumbers(props.select.mode)}>
                  <BuildPanel
                    slug={c().slug}
                    version={props.catalog.version}
                    rank={props.rank}
                    roles={[]}
                    mode={props.select.mode}
                    canImport
                  />
                </Show>
              </>
            )}
          </Show>
          <ModeDraft select={props.select} catalog={props.catalog} part="teams" onOpen={props.onOpen} />
        </div>
      </Show>
      <Show when={!duel() && laned()}>
        <div class="draft-center">
          <AutoTurn select={props.select} catalog={props.catalog} />
          <BanHelp
            select={props.select}
            catalog={props.catalog}
            snapshot={props.snapshot}
            rank={props.rank}
            onOpen={props.onOpen}
          />
          <DraftHelp
            part="picks"
            select={props.select}
            catalog={props.catalog}
            snapshot={props.snapshot}
            rank={props.rank}
            onOpen={props.onOpen}
          />
          <Show when={banned()}>
            {(c) => (
              <section class="my-pick struck" aria-label="Your pick was banned">
                <img class="stage-art" decoding="async" src={championArt("splash", c().slug)} alt="" />
                <h2>{c().name}</h2>
                <span class="struck-tag" role="status">
                  Banned
                </span>
              </section>
            )}
          </Show>
          <Show when={mine()}>
            {(c) => (
              <>
                <Pick slug={c().slug} skin={me()?.skin} />
                <BuildPanel
                  slug={c().slug}
                  version={props.catalog.version}
                  rank={props.rank}
                  roles={roles(c().slug)}
                  canImport
                />
              </>
            )}
          </Show>
        </div>
      </Show>
    </article>
  );
}

/**
 * Champion select of a duel: the duel itself, what would keep it from counting, the champion it is
 * set to in place of pick suggestions, and the build with its set runes: the build of the map the
 * duel is played on, the Howling Abyss's. A duel has no bans to suggest and no pool to pick from.
 */
function DuelDraft(props: {
  duel: Duel;
  view: DuelView;
  select: ChampSelect;
  catalog: Catalog;
  rank: RankFilter;
  roles: (slug: string) => Role[];
  pick: (pick: { slug: string; skin: number | null | undefined }) => JSX.Element;
}) {
  const me = () => props.select.allies.find((p) => p.is_me);
  const shown = () => me()?.champion ?? null;
  const theirs = () => props.select.enemies[0]?.champion ?? null;
  const set = () => lockedPicks(props.duel, props.view.me)?.[0] ?? null;
  /** The champion the build is for: the one shown in the client, else the one the duel sets. */
  const champion = () => championById(props.catalog, shown() ?? set());
  const name = (id: number) => championById(props.catalog, id)?.name ?? "the set champion";
  const warnings = () => draftWarnings(props.duel, props.view.me, shown(), props.view.runes_worn, name);
  const runes = createMemo(() => {
    const ids = props.duel.terms.runes;
    return ids ? fetchDuelRunePage(ids) : null;
  });
  const show = (id: number) =>
    hoverChampion("pick", id).then(
      (done) => toast(done ? `${name(id)} is shown in the client. Lock it in there.` : "Pick it in the client."),
      (err) => toastFailure("Could not show it in the client.", err),
    );
  const locked = () => {
    const page = runes();
    const ids = props.duel.terms.runes;
    if (!page || !ids) return undefined;
    return {
      runes: page,
      by: "duel",
      onImport: () => importDuelRunes(ids).then((name) => (name ? `Runes imported as ${name}.` : "Runes imported.")),
    };
  };
  return (
    <div class="draft-center">
      <DuelStage
        duel={props.duel}
        view={props.view}
        catalog={props.catalog}
        shown={[shown(), theirs()]}
        warnings={warnings()}
        status={stageText(props.view)}
      />
      <Show when={set() !== null && shown() !== set() ? set() : null}>
        {(id) => (
          <section class="duel-set" aria-label="Set champion">
            <ChampionIcon catalog={props.catalog} slug={championById(props.catalog, id())?.slug ?? ""} size={48} />
            <p>
              <b>This duel is played on {name(id())}</b>
              <span class="dim">Pick it in the client, or show it there from here.</span>
            </p>
            <button type="button" onClick={() => void show(id())}>
              Show in client
            </button>
          </section>
        )}
      </Show>
      <Show when={champion()}>
        {(c) => (
          <>
            <props.pick slug={c().slug} skin={me()?.skin} />
            <Errored fallback={null}>
              <Loading fallback={null}>
                <BuildPanel
                  slug={c().slug}
                  version={props.catalog.version}
                  rank={props.rank}
                  roles={hasLanes(props.select.mode) ? props.roles(c().slug) : []}
                  mode={props.select.mode}
                  locked={locked()}
                  canImport
                />
              </Loading>
            </Errored>
          </>
        )}
      </Show>
    </div>
  );
}

/**
 * From the loading screen on, a live screen for a second monitor beside the game: the player's
 * champion with their numbers now, then what changes most first: CS and gold against the usual, the
 * timeline, the badges, items and deaths so far, then the build, the lane and both teams.
 */
export function GameNow(props: {
  players: LivePlayer[];
  /** The game as the live screen shows it, once a game second; null until the game answers. */
  live: LiveView | null;
  catalog: Catalog;
  rank: RankFilter;
  region: Region;
  /** The player's favourite skin on each champion. */
  favourites: Favourites;
  /** How rare each badge is, by id. */
  rarity: Map<string, Rarity>;
  /** The kind of game, as champion select told it, until the game itself says. */
  mode?: GameMode;
  /** The player's duels: the game of the duel that is on shows what it is played to. */
  duels?: DuelView | null;
  /** This patch's champions by role, for the role a duel's build is read in. */
  rows?: TierRow[];
  onOpen: (slug: string) => void;
  onOpenPlayer: (riotId: string) => void;
}) {
  const me = () => props.players.find((p) => p.is_me);
  const mode = (): GameMode => props.live?.mode ?? props.mode ?? "rift";
  const laned = () => hasLanes(mode());
  const duel = () => duelOn(props.duels ?? null);
  /** The role the build is read in: the game's, else the one the champion is played in most. */
  const position = (m: LivePlayer): Role | null => {
    if (!laned()) return null;
    const played = (props.rows ?? [])
      .filter((r) => championBySlug(props.catalog, m.champion)?.id === r.champion.id)
      .toSorted((a, b) => b.games - a.games)[0];
    return m.position ?? played?.role ?? "MIDDLE";
  };
  const name = (slug: string) => championName(props.catalog, slug);
  /** The skin a champion of this game wears, as the game shows it. */
  const skin = (slug: string) => props.players.find((p) => p.champion === slug)?.skin ?? null;
  // This patch's numbers, for how the enemy five's damage splits; the screen stands without them.
  const [snapshot, setSnapshot] = createSignal<StatsSnapshot | null>(null);
  createEffect(
    () => props.rank,
    (rank) =>
      void fetchStats(rank).then(
        (stats) => setSnapshot(stats.snapshot),
        () => {},
      ),
  );
  const theirs = () => {
    const stats = snapshot();
    if (!stats) return null;
    const enemies = props.players.flatMap((p) => {
      const champion = p.ally ? undefined : championBySlug(props.catalog, p.champion);
      return champion ? [{ champion: champion.id, role: p.position }] : [];
    });
    return teamSplit(enemies, stats);
  };
  return (
    <article class="now game-now">
      <Show when={me()}>
        {(m) => (
          <>
            <section class="stage game-stage" aria-label="Your game">
              <img
                class="stage-art"
                src={championArt("splash", m().champion, ownSkin(props.favourites, m().champion, m().skin))}
                alt=""
              />
              <div class="stage-body">
                <h2 class="stage-title">{name(m().champion)}</h2>
                <Show when={!laned() && !duel()}>
                  <span class="mode-tag">{MODE_LABEL[mode()]}</span>
                </Show>
                <Show when={laned() && !duel()}>
                  <FocusGoal />
                </Show>
                <BadgeRuns />
              </div>
            </section>
            <Show when={duel()}>
              {(d) => (
                <DuelStage
                  duel={d()}
                  view={props.duels as DuelView}
                  catalog={props.catalog}
                  live={props.duels?.live}
                  status={props.duels?.live?.verdict || props.duels?.live?.void_reason ? null : "Playing"}
                />
              )}
            </Show>
            <Show when={props.live}>
              {(view) => (
                <LiveBoard
                  view={view()}
                  version={props.catalog.version}
                  rarity={props.rarity}
                  name={name}
                  skin={skin}
                  theirs={laned() ? theirs() : null}
                />
              )}
            </Show>
            <div class="game-body">
              <Show when={hasNumbers(mode())}>
                <GameBuild
                  slug={m().champion}
                  position={position(m())}
                  rank={props.rank}
                  worn={props.live?.runes ?? null}
                  mode={mode()}
                />
              </Show>
              <Show when={laned() && !duel()}>
                <LanePlan
                  players={props.players}
                  catalog={props.catalog}
                  rank={props.rank}
                  onOpen={props.onOpen}
                  at={props.live?.at ?? null}
                  now={props.live?.opponent ? { me: props.live.score, them: props.live.opponent } : null}
                />
                <GameClock
                  players={props.players}
                  catalog={props.catalog}
                  rank={props.rank}
                  at={props.live?.at ?? null}
                />
              </Show>
            </div>
          </>
        )}
      </Show>
      <LiveGamePanel
        players={props.players}
        region={props.region}
        catalog={props.catalog}
        onOpen={props.onOpen}
        onOpenPlayer={props.onOpenPlayer}
      />
    </article>
  );
}

/** The player's own damage on the result, once the client's end-of-game numbers are in. */
const DAMAGE = [
  { key: "damage", label: "Damage" },
  { key: "damage_turrets", label: "To towers" },
  { key: "damage_objectives", label: "To objectives" },
] as const;

/** A game that ended as a remake: what it was and how long it ran, and on to the next. */
export function RemakeNow(props: { game: Seen; catalog: Catalog; favourites: Favourites; onDone: () => void }) {
  return (
    <article class="now after-now">
      <section class="result-stage" aria-label="Result">
        <img
          class="stage-art"
          src={championArt(
            "splash",
            props.game.champion,
            ownSkin(props.favourites, props.game.champion, props.game.skin),
          )}
          alt=""
        />
        <div class="stage-body">
          <h1 class="stage-title">Remake</h1>
          <div class="thirds">
            <span class="third">
              <b>{championName(props.catalog, props.game.champion)}</b>
              <span>{clock(props.game.seconds)}</span>
            </span>
          </div>
          <button type="button" class="next-game" onClick={() => props.onDone()}>
            Next game <Icon name="right" />
          </button>
        </div>
      </section>
    </article>
  );
}

/**
 * Just after a game: the result with the player's own line, how the focus goal went and the badges,
 * both teams' scoreboard, then the review: the one thing, clips, a note and each death.
 */
export function AfterNow(props: {
  game: GameRecord;
  catalog: Catalog;
  /** The stats server answers, so the boards and usual numbers can be shown. */
  online: boolean;
  /** The player's favourite skin on each champion. */
  favourites: Favourites;
  /** The game's badges: Riot's once its timeline has them, else the ones the game itself proved. */
  badges: Badge[];
  /** How rare each badge is, by id. */
  rarity: Map<string, Rarity>;
  /** The player's duels: a game that was a duel's leads with how the duel went. */
  duels?: DuelView | null;
  onChange: () => void;
  onDone: () => void;
  onOpenPlayer?: (riotId: string) => void;
  onOpenChampion?: (slug: string) => void;
}) {
  const name = (slug: string) => championName(props.catalog, slug);
  const csPerMinute = (cs: number) => perMinute(cs, props.game.seconds);
  const result = () => (props.game.won === null ? "Game over" : props.game.won ? "Victory" : "Defeat");
  /** The player's own line on the scoreboard the game showed at its end. */
  const mine = () => props.game.teams?.flatMap((t) => t.players).find((p) => p.me) ?? null;
  /**
   * The player's CS: the scoreboard counts it in tens, so the count at the game's last whole
   * minute stands when it is the higher of the two.
   */
  const ownCs = (shown: number) => Math.max(shown, props.game.cs.at(-1) ?? 0);
  const laned = () => hasLanes(props.game.mode);
  const fought = () => duelOf(props.game, props.duels ?? null);
  // The game just recorded is the goal book's latest, so the book's run of goals met ends with it.
  const [streak, setStreak] = createSignal<number>();
  fetchGoals().then(
    (summary) => setStreak(summary.streak),
    () => {},
  );
  return (
    <article class="now after-now">
      {/* The game on one side, what to take from it on the other: side by side in a wide window. */}
      <div class="after-game">
        <section
          class={["result-stage", props.game.won ? "win" : props.game.won === false ? "loss" : ""]}
          aria-label="Result"
        >
          <img
            class="stage-art"
            src={championArt(
              "splash",
              props.game.champion,
              ownSkin(props.favourites, props.game.champion, props.game.skin),
            )}
            alt=""
          />
          <div class="stage-body">
            <h1 class="stage-title">{result()}</h1>
            <Show when={!laned() && !fought()}>
              <span class="mode-tag">{MODE_LABEL[props.game.mode ?? "rift"]}</span>
            </Show>
            <div class="thirds">
              <span class="third">
                <b>{name(props.game.champion)}</b>
                <span>{clock(props.game.seconds)}</span>
              </span>
              <Show
                when={mine()}
                fallback={
                  <>
                    <span class="third">
                      <b>CS/min</b>
                      <span>{csPerMinute(props.game.cs.at(-1) ?? 0)}</span>
                    </span>
                    <span class="third">
                      <b>Deaths</b>
                      <span>{props.game.deaths.length}</span>
                    </span>
                  </>
                }
              >
                {(line) => (
                  <>
                    <span class="third">
                      <b>K / D / A</b>
                      <span>
                        {line().kills} / {line().deaths} / {line().assists}
                      </span>
                    </span>
                    <span class="third">
                      <b>CS</b>
                      <span>
                        {ownCs(line().cs)} · {csPerMinute(ownCs(line().cs))}/min
                      </span>
                    </span>
                    <Show when={laned() && line().vision}>
                      {(vision) => (
                        <span class="third">
                          <b>Vision</b>
                          <span>{vision()}</span>
                        </span>
                      )}
                    </Show>
                    <For each={DAMAGE}>
                      {(d) => (
                        <Show when={line()[d.key]}>
                          {(dealt) => (
                            <span class="third">
                              <b>{d.label}</b>
                              <span>{big(dealt())}</span>
                            </span>
                          )}
                        </Show>
                      )}
                    </For>
                  </>
                )}
              </Show>
            </div>
            <button type="button" class="next-game" onClick={() => props.onDone()}>
              Next game <Icon name="right" />
            </button>
          </div>
        </section>
        <Show when={fought()}>
          {(d) => (
            <DuelStage
              duel={d().duel}
              view={props.duels as DuelView}
              catalog={props.catalog}
              live={props.duels?.live}
              result={d().result}
              status={d().result || props.duels?.live?.verdict ? null : stageText(props.duels as DuelView)}
            />
          )}
        </Show>
        <Show when={!underConstruction("duels") && !fought() && laned() && props.game.game_id}>
          {(id) => <DuelButton gameId={id()} catalog={props.catalog} />}
        </Show>
        <GameHighlights game={props.game} badges={props.badges} rarity={props.rarity} streak={streak()} />
        <FirstClear game={props.game} name={name} />
        <Show when={props.game.teams}>
          <Teams
            sources={[{ kind: "recorded", endedAt: props.game.ended_at }]}
            catalog={props.catalog}
            onOpenPlayer={props.onOpenPlayer}
            onOpenChampion={props.onOpenChampion}
          />
        </Show>
      </div>
      <GameReview game={props.game} name={name} online={props.online} onChange={props.onChange} />
    </article>
  );
}

/** How long after a duel is made its game can still end, in seconds: the lobby, the picks and a long game. */
const DUEL_SPAN = 60 * 60;

/**
 * The duel a recorded game was, if it was one: a game of one against one, with the duel that is on
 * still waiting on its result, or the last one settled made within the game's reach. Its result is
 * the server's once it has one.
 */
export function duelOf(
  game: GameRecord,
  view: DuelView | null,
): { duel: Duel; result: { title: string; line: string; won: boolean | null } | null } | null {
  if (!view || !game.teams?.every((t) => t.players.length === 1)) return null;
  const on = duelOn(view);
  if (on) return { duel: on, result: null };
  const last = view.home.last;
  const ended = game.ended_at / 1000;
  if (!last || last.created_at > ended || ended - last.created_at > DUEL_SPAN) return null;
  if (last.state !== "finished" && last.state !== "void") return null;
  return {
    duel: last,
    result: { ...resultText(last, view.me), won: last.state === "void" ? null : last.winner === view.me },
  };
}
