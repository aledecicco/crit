import {
  createDeferred,
  createEffect,
  createMemo,
  createSignal,
  Errored,
  For,
  Loading,
  Match,
  onCleanup,
  Show,
  Switch,
  untrack,
} from "solid-js";
import {
  fetchBadgeRarity,
  fetchCatalog,
  fetchChampSelect,
  fetchDuelView,
  fetchGames,
  fetchLiveGame,
  fetchLiveView,
  fetchMatchHistory,
  fetchMe,
  fetchProfile,
  fetchSettings,
  fetchStats,
  fetchTimelines,
  onChampSelect,
  onDuels,
  onGames,
  onLiveGame,
  onLiveView,
  onSettings,
  profileIcon,
  queuePhase,
  saveSettings,
} from "./api";
import { BoardsPage } from "./BoardsPage";
import { type Rarity, rarities } from "./badges";
import { ChampionPage } from "./ChampionPage";
import { underConstruction } from "./construction";
import { DuelChallenge } from "./DuelChallenge";
import { DuelsPage } from "./DuelsPage";
import { duelOn } from "./duels";
import { GroupsPage } from "./GroupsPage";
import { type Own, ownLines } from "./gameline";
import { type Destination, Home } from "./Home";
import { InsightsPage } from "./InsightsPage";
import { Icon } from "./icons";
import { hasLanes } from "./modes";
import { AfterNow, DraftNow, GameNow, LoadingNow, RemakeNow } from "./NowViews";
import { setOwner } from "./own";
import { PatchNotesPage } from "./PatchNotesPage";
import { PlayerSearch } from "./PlayerSearch";
import { ProfilePage } from "./ProfilePage";
import { type LivePhase, livePhase, PHASE_LABEL, remade, type Seen, seen } from "./phase";
import { mainRoles } from "./pool";
import { riotIdText } from "./profile";
import { ReadyCheck } from "./ReadyCheck";
import { SettingsPage } from "./SettingsPage";
import { SignIn } from "./SignIn";
import { Empty, failed } from "./States";
import { DEFAULT_PREFS } from "./settings";
import { share } from "./share";
import { favouriteSkins } from "./skins";
import { TierList } from "./TierList";
import { toastFailure } from "./Toast";
import { tip } from "./Tooltip";
import { tierRows } from "./tier";
import type {
  ChampSelect,
  DuelView,
  GameRecord,
  LivePlayer,
  LiveView,
  MatchView,
  Me,
  OwnGame,
  Prefs,
  ProfileView,
  QueuePhase,
  RankFilter,
  Region,
  Role,
} from "./types";
import { UnderConstruction } from "./UnderConstruction";
import { UpdateBanner } from "./UpdateBanner";

type View =
  | { kind: "now" }
  | { kind: "settings" }
  | { kind: Exclude<Destination, "profile"> }
  /** The player's own profile; `game` is the `ended_at` of the game to open on it. */
  | { kind: "profile"; game?: number }
  | { kind: "champion"; slug: string }
  | { kind: "player"; region: Region; riotId: string };

/** The sections, and whether each needs real numbers to show anything. The profile opens from the player's icon. */
const SECTIONS: { kind: Destination; label: string; needsOnline: boolean }[] = [
  { kind: "champions", label: "Champions", needsOnline: false },
  { kind: "insights", label: "Insights", needsOnline: false },
  { kind: "groups", label: "Groups", needsOnline: false },
  { kind: "duels", label: "Duels", needsOnline: false },
  { kind: "boards", label: "Boards", needsOnline: true },
];

/** The profile button's face until the player's own icon can show. */
const noFace = () => <Icon name="user" size={18} />;

/** Whether a section is under construction. */
const building = (kind: Destination) => (kind === "duels" || kind === "boards") && underConstruction(kind);

/** How often the app rechecks the clock, so a finished game leaves the Now tab on time. */
const TICK_MS = 30_000;
/** How often the client's queue state is read: fast enough to answer a match found in time. */
const QUEUE_MS = 1500;

/** How long a game that ended stays on screen when its record never comes. */
const ENDING_MS = 10_000;
/** Where the window keeps which game's review last came up, by its `ended_at`. */
const REVIEWED_KEY = "crit.reviewed";

export function App(props: { now?: () => number }) {
  // What the player set about the app, for their account; Crit's defaults until it answers.
  const [prefs, setPrefs] = createSignal<Prefs>(DEFAULT_PREFS);
  /** The rank the stats show: the player's choice on the page, their setting until they make one. */
  const [chosenRank, setRank] = createSignal<RankFilter | null>(null);
  const rank = () => chosenRank() ?? prefs().stats_rank;

  // `?view=profile` opens a section directly in the browser preview (src/preview).
  const asked = import.meta.env.DEV ? new URLSearchParams(location.search).get("view") : null;
  const [view, setView] = createSignal<View>(
    SECTIONS.some((s) => s.kind === asked) || asked === "profile" || asked === "patch-notes"
      ? { kind: asked as Destination }
      : { kind: "now" },
  );
  // Each page the player opens is an entry in the window's history, so its back and forward
  // (the mouse's side buttons, Alt with an arrow) walk the pages they went through.
  const [at, setAt] = createSignal(0);
  window.history.replaceState({ view: untrack(view), at: 0 }, "");
  const same = (a: View, b: View) => JSON.stringify(a) === JSON.stringify(b);
  const show = (next: View) => {
    if (same(next, untrack(view))) return;
    setAt((n) => n + 1);
    window.history.pushState({ view: next, at: untrack(at) }, "");
    setView(next);
  };
  const walked = (e: PopStateEvent) => {
    const to = e.state as { view?: View; at?: number } | null;
    if (!to?.view) return;
    browse(to.view);
    setAt(to.at ?? 0);
    setView(to.view);
  };
  window.addEventListener("popstate", walked);
  onCleanup(() => window.removeEventListener("popstate", walked));
  /** Set when the player browses away during a live phase; Crit stops cutting to the phase until they return. */
  const [paused, setPaused] = createSignal(false);

  const [champSelect, setChampSelect] = createSignal<ChampSelect | null>(null);
  const [liveGame, setLiveGame] = createSignal<LivePlayer[] | null>(null);
  // Listen before reading the current state, so no change between the two is missed, and let an
  // event that lands first win over the older answer to the read.
  // The client tells its whole state again on each change: what did not change stays the object
  // it was, so the screens redraw only what did.
  const follow = <T,>(
    listen: (cb: (v: T) => void) => Promise<() => void>,
    read: () => Promise<T>,
    take: (keep: (before: T) => T) => void,
  ) => {
    const set = (v: T) => take((before) => share(before, v));
    let heard = false;
    return listen((v) => {
      heard = true;
      set(v);
    }).then((stop) => {
      read().then(
        (v) => heard || set(v),
        () => {},
      );
      return stop;
    });
  };
  const stopSelect = follow(onChampSelect, fetchChampSelect, setChampSelect);
  /** Champion select as it last stood, for the loading screen between it and the game. */
  const lastSelect = createMemo<ChampSelect | null>((before) => champSelect() ?? before ?? null);
  // A game that ends stays on screen until its record is read, so its review follows it with no
  // other screen between: the app says the game is gone, then that the games changed.
  let ending: ReturnType<typeof setTimeout> | undefined;
  const endGame = () => {
    clearTimeout(ending);
    ending = undefined;
    // A remake leaves no record to review: the game as it last stood is all there is to show.
    const last = untrack(lastSeen);
    if (remade(last)) setRemake(last);
    setLiveGame(null);
    // The client is asked its phase every so often: until it answers, the game it was in is over.
    setQueue((q) => (q === "in_game" ? "playing" : q));
  };
  onCleanup(() => clearTimeout(ending));
  const stopLive = follow(onLiveGame, fetchLiveGame, (keep: (before: LivePlayer[] | null) => LivePlayer[] | null) => {
    const before = untrack(liveGame);
    const next = keep(before);
    if (before !== null && next === null) {
      ending ??= setTimeout(endGame, ENDING_MS);
      return;
    }
    clearTimeout(ending);
    ending = undefined;
    // The next game is on: the remake before it is behind the player.
    if (next !== null) setRemake(null);
    setLiveGame(next);
  });
  const [liveView, setLiveView] = createSignal<LiveView | null>(null);
  /** The running game as it last stood, kept once it is gone. */
  const lastSeen = createMemo<Seen | null>((before) => seen(liveGame(), liveView()) ?? before ?? null);
  /** The game that just ended as a remake, until the player moves on or the next one starts. */
  const [remake, setRemake] = createSignal<Seen | null>(null);
  createEffect(
    () => champSelect() !== null,
    (drafting) => {
      if (drafting) setRemake(null);
    },
  );
  const stopView = follow(onLiveView, fetchLiveView, setLiveView);
  // The player's duels, as the app sees them every few seconds: a challenge shows wherever they are.
  const [duels, setDuels] = createSignal<DuelView | null>(null);
  const stopDuels = underConstruction("duels") ? Promise.resolve(() => {}) : follow(onDuels, fetchDuelView, setDuels);
  const stopSettings = follow(onSettings, fetchSettings, (keep: (before: Prefs | null) => Prefs | null) =>
    setPrefs((before) => keep(before) ?? before),
  );
  const change = (next: Prefs) => {
    setPrefs(next);
    void saveSettings(next).catch(() => {});
  };
  // Read without suspending: the phase and the home screen work before (and without) the player's games.
  const [games, setGames] = createSignal<GameRecord[]>([]);
  // Their timelines come from the Crit server, for the badges, levels and takedowns of each game.
  const [timelines, setTimelines] = createSignal<OwnGame[]>([]);
  const loadGames = () => {
    // Asked once the game is gone, the answer has its record.
    const ended = ending !== undefined;
    void fetchGames().then(
      (all) => {
        setGames((before) => share(before, all));
        if (ended) endGame();
        fetchTimelines().then(
          (t) => setTimelines((before) => share(before, t.games)),
          () => setTimelines([]),
        );
      },
      () => {
        if (ended) endGame();
      },
    );
  };
  loadGames();
  // The client's list of the player's latest games, kept for the session: read when the client
  // opens and after each game, the last list staying while the client is closed.
  const [history, setHistory] = createSignal<MatchView[]>([]);
  const readHistory = () =>
    void fetchMatchHistory().then(
      (found) => found && setHistory((before) => share(before, found)),
      () => {},
    );
  const stopGames = onGames(() => {
    loadGames();
    readHistory();
  });
  const favourites = createMemo(() => favouriteSkins(games()));
  const [clock, setClock] = createSignal((props.now ?? Date.now)());
  const tick = setInterval(() => setClock((props.now ?? Date.now)()), TICK_MS);
  onCleanup(() => {
    clearInterval(tick);
    for (const stop of [stopSelect, stopLive, stopView, stopGames, stopDuels, stopSettings])
      void stop.then((unlisten) => unlisten());
  });

  const catalog = createMemo(() => fetchCatalog());
  const stats = createMemo(() => fetchStats(rank()));
  /** Whether real numbers come in, so what needs them can be used: false until they answer. */
  const online = createMemo(
    () =>
      fetchStats("ALL").then(
        (s) => !s.mocked,
        () => false,
      ),
    { loadingValue: false },
  );
  /** The region the player plays on: the client's own word, else what it recorded with their games. */
  const ownRegion = (): Region => me()?.region ?? games().find((g) => g.player)?.player?.region ?? "EUW1";
  /** The player's main and second role, as their games show them. */
  // What the player's own play is read from: games with lanes. ARAM and the other modes are kept
  // and listed, but a pool, a main role, a habit or a throw is a thing of Summoner's Rift.
  const laned = createMemo(() => games().filter((g) => hasLanes(g.mode)));
  const roles = createMemo(() => mainRoles(laned()));
  /** The Champions list's role: the player's main role until they choose one (null is every role). */
  const [chosenRole, setChosenRole] = createSignal<Role | null | undefined>(undefined);
  const listRole = () => {
    const chosen = chosenRole();
    return chosen === undefined ? (roles()[0] ?? null) : chosen;
  };
  /** The signed-in player: undefined until the client answers, null without one. Read again when the client opens. */
  const [me, setMe] = createSignal<Me | null | undefined>(undefined);
  const readMe = () =>
    void fetchMe().then(
      (m) => setMe((before) => share(before, m)),
      () => setMe(null),
    );
  readMe();
  readHistory();
  // What the window keeps for the player is kept per account.
  createEffect(
    () => me()?.puuid || null,
    (puuid) => void setOwner(puuid),
  );
  const meId = () => {
    const m = me();
    return m ? riotIdText(m.riot_id) : null;
  };
  // The player's profile from the Crit server adds Riot's record of their games; a made-up one says
  // nothing of them.
  // Asked again when the player or their games change, the last answer standing meanwhile: the
  // rest of the window never waits for it.
  const matches = createDeferred(
    (): MatchView[] | Promise<MatchView[]> => {
      const id = online() ? meId() : null;
      const region = ownRegion();
      void games().length;
      if (id === null) return [];
      return fetchProfile(region, id).then(
        (p) => (p.mocked ? [] : p.matches),
        () => [],
      );
    },
    { loadingValue: [] },
  );
  const own = (): Own => ({
    region: ownRegion(),
    records: games(),
    timelines: timelines(),
    matches: [...history(), ...matches()],
  });
  // How rare each badge is, once a session; without the stats server plates show no rarity.
  const [rarity, setRarity] = createSignal(new Map<string, Rarity>());
  fetchBadgeRarity().then(
    (found) => setRarity(rarities(found)),
    () => {},
  );
  const lines = createMemo(() => ownLines(own(), catalog()));
  /** Whether a profile is the signed-in player's own. */
  const isMe = (region: Region, riotId: string) =>
    region === ownRegion() && riotId.toLowerCase() === meId()?.toLowerCase();
  const rows = createMemo(() => tierRows(catalog(), stats().snapshot));

  // The game the player moved on from: by Next game, or by closing Crit after its review came up,
  // so a game is reviewed on the Now tab in one run of Crit only.
  const [movedOnFrom, setMovedOnFrom] = createSignal<number | null>(Number(localStorage.getItem(REVIEWED_KEY)) || null);
  // The client's own queue state: a match found to answer, and a game loading before it answers.
  const [queue, setQueue] = createSignal<QueuePhase | null>(null);
  const readQueue = () =>
    void queuePhase().then(
      (q) => setQueue((before) => share(before, q)),
      () => setQueue(null),
    );
  readQueue();
  // A client still starting, or not yet signed in, cannot say who plays: ask again until it does.
  const shownNow = () => {
    const m = untrack(me);
    return m != null && m.seen_at == null;
  };
  const queueTimer = setInterval(() => {
    readQueue();
    if (untrack(queue) !== null && !shownNow()) {
      readMe();
      readHistory();
    }
  }, QUEUE_MS);
  onCleanup(() => clearInterval(queueTimer));
  createEffect(
    () => queue() !== null,
    (open) => {
      // Closed, the player stands as the client last showed them, with since when.
      readMe();
      if (open) readHistory();
    },
  );
  const phase = createMemo(() => livePhase(champSelect(), liveGame(), queue(), games()[0], clock(), movedOnFrom()));

  createEffect(
    () => (phase() === "after" ? games()[0]?.ended_at : undefined),
    (reviewed) => {
      if (reviewed !== undefined) localStorage.setItem(REVIEWED_KEY, String(reviewed));
    },
  );

  let previous: LivePhase = "home";
  createEffect(
    () => ({ next: phase(), browsing: paused(), follows: prefs().follow_game }),
    ({ next, browsing, follows }) => {
      const changed = next !== previous;
      previous = next;
      // The player who turned following off goes to the Now tab themself.
      if (!changed || !follows) return;
      // A new champion select starts a new game: follow it again even if the player browsed away last time.
      if (next === "draft") setPaused(false);
      else if (browsing) return;
      show({ kind: "now" });
    },
  );

  /** Browsing away during a live phase stops Crit cutting to it; the Now tab follows it again. */
  function browse(next: View) {
    if (next.kind === "now") setPaused(false);
    else if (untrack(phase) !== "home") setPaused(true);
  }
  const go = (next: View) => {
    browse(next);
    show(next);
  };
  /** A page's own Back is the window's: the page before it, or home when it was the first. */
  const goBack = () => (at() > 0 ? window.history.back() : go({ kind: "now" }));
  const openChampion = (slug: string) => go({ kind: "champion", slug });
  /** Opens a player on the player's own region, as for the players of their game. */
  const openPlayer = (id: string) =>
    go(isMe(ownRegion(), id) ? { kind: "profile" } : { kind: "player", region: ownRegion(), riotId: id });
  /** The player's own profile as the client shows them, for when it cannot be looked up. */
  const myProfile = (): ProfileView | undefined => {
    const m = me();
    if (!m) return undefined;
    return {
      mocked: false,
      riot_id: m.riot_id,
      region: ownRegion(),
      level: m.level,
      profile_icon: m.profile_icon,
      ranked: m.solo ? [{ queue: "RANKED_SOLO_5x5", ...m.solo }] : [],
      matches: [],
    };
  };

  const championSlug = () => {
    const v = view();
    return v.kind === "champion" ? v.slug : null;
  };
  const player = () => {
    const v = view();
    return v.kind === "player" ? v : null;
  };
  const selectedGame = () => {
    const v = view();
    return v.kind === "profile" ? v.game : undefined;
  };
  /** What the player's own profile opens afresh for: the account, and the game to open on it. */
  const myPage = createMemo(() => (meId() === null ? null : `${meId()} ${selectedGame() ?? ""}`));
  const live = () => phase() !== "home";
  /** A section that needs real numbers stays shut without them; one under construction opens on its screen. */
  const closed = (s: (typeof SECTIONS)[number]) => s.needsOnline && !online() && !building(s.kind);
  const calling = () => live() && view().kind !== "now";

  // In a window too narrow for every section, the one the player is on is kept in sight.
  let sections: HTMLElement | undefined;
  const reveal = () => {
    sections?.querySelector('[aria-current="page"]')?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  };
  createEffect(() => view().kind, reveal);

  return (
    <div class="app">
      <UpdateBanner />
      <header class="bug">
        <button type="button" class="brand" onClick={() => go({ kind: "now" })}>
          <img src="/logo.svg" alt="Crit" />
        </button>
        <nav
          class="sections"
          aria-label="Sections"
          ref={sections}
          onWheel={(e) => {
            // A mouse wheel turns one way: over the sections it moves along them.
            if (e.deltaX === 0) e.currentTarget.scrollLeft += e.deltaY;
          }}
        >
          <button
            type="button"
            class={["tab", "now-tab", { live: live(), calling: calling() }]}
            aria-current={view().kind === "now" ? "page" : undefined}
            onClick={() => go({ kind: "now" })}
          >
            <Show when={live()}>
              <span class="tally" aria-hidden="true" />
            </Show>
            {PHASE_LABEL[phase()]}
          </button>
          <For each={SECTIONS}>
            {(s) => (
              <button
                type="button"
                class="tab"
                aria-current={view().kind === s.kind ? "page" : undefined}
                disabled={closed(s)}
                onClick={() => go({ kind: s.kind })}
              >
                {s.label}
              </button>
            )}
          </For>
          <Errored fallback={null}>
            <Loading fallback={null}>
              <button
                type="button"
                class="tab"
                // The patch's tab comes once the patch is known: opened on it, the row turns to it then.
                ref={() => requestAnimationFrame(reveal)}
                aria-current={view().kind === "patch-notes" ? "page" : undefined}
                onClick={() => go({ kind: "patch-notes" })}
              >
                Patch {catalog().patch}
              </button>
            </Loading>
          </Errored>
        </nav>
        <div class="bug-right">
          <PlayerSearch region={ownRegion()} onFind={(region, riotId) => go({ kind: "player", region, riotId })} />
          <Show when={!underConstruction("sign-in")}>
            <SignIn online={online()} />
          </Show>
          <button
            type="button"
            class="tab icon-tab"
            aria-label="Settings"
            ref={tip(() => "Settings")}
            aria-current={view().kind === "settings" ? "page" : undefined}
            onClick={() => go({ kind: "settings" })}
          >
            <Icon name="settings" size={18} />
          </button>
          <button
            type="button"
            class="tab profile-tab"
            aria-label="Profile"
            ref={tip(() => "Profile")}
            aria-current={view().kind === "profile" ? "page" : undefined}
            onClick={() => go({ kind: "profile" })}
          >
            <span class="face">
              <Errored fallback={noFace()}>
                <Loading fallback={noFace()}>
                  <Show when={me()} fallback={noFace()}>
                    {(m) => (
                      <img src={profileIcon(catalog().version, m().profile_icon)} alt="" width="38" height="38" />
                    )}
                  </Show>
                </Loading>
              </Errored>
            </span>
          </button>
        </div>
      </header>

      <Show when={!(view().kind === "now" && phase() === "home")}>
        <ReadyCheck phase={queue()} />
      </Show>
      <Show when={!underConstruction("duels")}>
        <Loading fallback={null}>
          <DuelChallenge view={duels()} catalog={catalog()} now={props.now} />
        </Loading>
      </Show>
      <main>
        <Errored fallback={failed("Could not load data.")}>
          <Loading fallback={<div class="loading-bar" role="status" aria-label="Loading" />}>
            <Switch>
              <Match when={view().kind === "now" && phase() === "draft" && champSelect()}>
                {(select) => (
                  <DraftNow
                    select={select()}
                    catalog={catalog()}
                    snapshot={stats().snapshot}
                    rows={rows()}
                    mainRoles={roles()}
                    rank={rank()}
                    favourites={favourites()}
                    duels={duels()}
                    onOpen={openChampion}
                  />
                )}
              </Match>
              <Match when={view().kind === "now" && phase() === "game" && liveGame()}>
                {(players) => (
                  <GameNow
                    players={players()}
                    live={liveView()}
                    catalog={catalog()}
                    rank={rank()}
                    region={ownRegion()}
                    favourites={favourites()}
                    rarity={rarity()}
                    mode={lastSelect()?.mode}
                    duels={duels()}
                    rows={rows()}
                    onOpen={openChampion}
                    onOpenPlayer={openPlayer}
                  />
                )}
              </Match>
              <Match when={view().kind === "now" && phase() === "game"}>
                <LoadingNow
                  select={lastSelect()}
                  catalog={catalog()}
                  favourites={favourites()}
                  duel={duelOn(duels()) !== null}
                />
              </Match>
              <Match when={view().kind === "now" && phase() === "after" && games()[0]}>
                {(g) => (
                  <AfterNow
                    game={g()}
                    catalog={catalog()}
                    online={online()}
                    favourites={favourites()}
                    badges={lines().find((l) => l.endedAt === g().ended_at)?.badges ?? []}
                    rarity={rarity()}
                    duels={duels()}
                    onChange={loadGames}
                    onDone={() => setMovedOnFrom(g().ended_at)}
                    onOpenPlayer={openPlayer}
                    onOpenChampion={openChampion}
                  />
                )}
              </Match>
              <Match when={view().kind === "now" && phase() === "home" && remake()}>
                {(last) => (
                  <RemakeNow
                    game={last()}
                    catalog={catalog()}
                    favourites={favourites()}
                    onDone={() => setRemake(null)}
                  />
                )}
              </Match>
              <Match when={view().kind === "now"}>
                <Home
                  catalog={catalog()}
                  me={me()}
                  games={laned()}
                  recent={lines()}
                  rows={rows()}
                  online={online()}
                  onOpen={openChampion}
                  onOpenGame={(game) => go({ kind: "profile", game })}
                  onOpenPlayer={openPlayer}
                  onGo={(to) => go({ kind: to })}
                  now={props.now}
                />
              </Match>
              <Match when={view().kind === "champions"}>
                <TierList
                  catalog={catalog()}
                  rows={rows()}
                  role={listRole()}
                  onRole={setChosenRole}
                  rank={rank()}
                  onRank={setRank}
                  onOpen={openChampion}
                />
              </Match>
              {/* Keyed: another account, or another game to open, starts the page afresh. */}
              <Match when={view().kind === "profile"}>
                <Show
                  when={myPage()}
                  keyed
                  fallback={
                    <Empty title="No profile yet">Open the League client once and your games show up here.</Empty>
                  }
                >
                  {(_page) => (
                    <ProfilePage
                      region={ownRegion()}
                      riotId={meId() ?? ""}
                      catalog={catalog()}
                      snapshot={stats().snapshot}
                      detail={{
                        online: online(),
                        rarity: rarity(),
                        onChange: loadGames,
                        onOpenPlayer: openPlayer,
                        onOpenChampion: openChampion,
                      }}
                      own={own()}
                      onInsights={() => go({ kind: "insights" })}
                      duels={duels()}
                      standIn={myProfile()}
                      selected={selectedGame()}
                      now={props.now}
                    />
                  )}
                </Show>
              </Match>
              <Match when={view().kind === "insights"}>
                <InsightsPage catalog={catalog()} online={online()} />
              </Match>
              <Match when={view().kind === "duels" && underConstruction("duels")}>
                <UnderConstruction feature="duels" />
              </Match>
              <Match when={view().kind === "boards" && underConstruction("boards")}>
                <UnderConstruction feature="boards" />
              </Match>
              <Match when={view().kind === "duels"}>
                <DuelsPage view={duels()} now={props.now} />
              </Match>
              <Match when={view().kind === "settings"}>
                <SettingsPage prefs={prefs()} me={me()} onChange={change} />
              </Match>
              <Match when={view().kind === "groups"}>
                <GroupsPage catalog={catalog()} onOpenPlayer={openPlayer} />
              </Match>
              <Match when={view().kind === "boards"}>
                <BoardsPage catalog={catalog()} online={online()} />
              </Match>
              <Match when={view().kind === "patch-notes"}>
                <PatchNotesPage catalog={catalog()} onOpen={openChampion} />
              </Match>
              <Match when={championSlug()}>
                {(slug) => (
                  <ChampionPage
                    slug={slug()}
                    version={catalog().version}
                    rank={rank()}
                    roles={rows().filter((r) => r.champion.slug === slug())}
                    lengths={stats().snapshot.lengths}
                    canImport={champSelect() !== null}
                    catalog={catalog()}
                    games={games()}
                    region={ownRegion()}
                    onOpen={openChampion}
                    onOpenGame={(game) => go({ kind: "profile", game })}
                    onBack={goBack}
                  />
                )}
              </Match>
              <Match when={player()}>
                {(p) => (
                  /* Keyed: each player opens fresh, on its loading state, not on the last player's page. */
                  <Show when={p()} keyed>
                    {(v) => (
                      <ProfilePage
                        region={v.region}
                        riotId={v.riotId}
                        catalog={catalog()}
                        snapshot={stats().snapshot}
                        onBack={goBack}
                        detail={{
                          online: online(),
                          rarity: rarity(),
                          onChange: loadGames,
                          onOpenPlayer: (id) => go({ kind: "player", region: v.region, riotId: id }),
                          onOpenChampion: openChampion,
                        }}
                        own={isMe(v.region, v.riotId) ? own() : undefined}
                        onInsights={() => go({ kind: "insights" })}
                        duels={isMe(v.region, v.riotId) ? duels() : null}
                        now={props.now}
                      />
                    )}
                  </Show>
                )}
              </Match>
            </Switch>
          </Loading>
        </Errored>
      </main>

      <footer>
        <p>
          Crit isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially
          involved in producing or managing Riot Games properties. Riot Games, and all associated properties are
          trademarks or registered trademarks of Riot Games, Inc.
        </p>
      </footer>
    </div>
  );
}
