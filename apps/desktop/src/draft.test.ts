import { describe, expect, test } from "vitest";
import {
  followSelection,
  likelyOpponent,
  mainRole,
  myRole,
  type OwnGame,
  readPick,
  suggest,
  banSuggestions as suggestBans,
  unavailable,
} from "./draft";
import type { ChampSelect, ChampSelectPlayer, Matchups, StatsSnapshot } from "./types";

const player = (cell_id: number, overrides: Partial<ChampSelectPlayer> = {}): ChampSelectPlayer => ({
  cell_id,
  position: null,
  champion: null,
  pick: "none",
  is_me: false,
  acting: null,
  banning: null,
  summoner_spells: null,
  skin: null,
  ...overrides,
});

// Ahri 103, Zed 238, Orianna 61, Syndra 134, Lux 99, Yasuo 157, Wukong 62.
const snapshot: StatsSnapshot = {
  patch: "16.23",
  rank: "ALL",
  total_matches: 100_000,
  bans: [],
  rows: [
    { champion: 103, role: "MIDDLE", games: 5000, wins: 2550 },
    { champion: 61, role: "MIDDLE", games: 4000, wins: 2000 },
    { champion: 134, role: "MIDDLE", games: 3000, wins: 1560 },
    { champion: 99, role: "MIDDLE", games: 50, wins: 40 },
    { champion: 99, role: "UTILITY", games: 6000, wins: 3060 },
    { champion: 238, role: "MIDDLE", games: 6000, wins: 3000 },
    { champion: 157, role: "MIDDLE", games: 2000, wins: 980 },
    { champion: 157, role: "TOP", games: 2500, wins: 1250 },
    { champion: 62, role: "TOP", games: 3000, wins: 1500 },
  ],
};

function select(overrides: Partial<ChampSelect> = {}): ChampSelect {
  return {
    phase: "BAN_PICK",
    queue_id: 420,
    mode: "rift",
    bench: [],
    allies: [player(0, { position: "TOP" }), player(1, { position: "MIDDLE", is_me: true })],
    enemies: [player(5, { champion: 238, pick: "locked" }), player(6, { champion: 62, pick: "locked" })],
    ally_bans: [],
    enemy_bans: [],
    ...overrides,
  };
}

const matchups = (champion: number, opponents: Matchups["opponents"]): [number, Matchups] => [
  champion,
  { champion, role: "MIDDLE", patch: "16.23", rank: "ALL", opponents },
];

describe("draft help", () => {
  test("finds the player's role, and what is taken", () => {
    expect(myRole(select())).toBe("MIDDLE");
    const taken = unavailable(
      select({
        allies: [player(0, { champion: 134, pick: "hovering" }), player(1, { champion: 103, is_me: true })],
        ally_bans: [99],
        enemy_bans: [61],
      }),
    );
    expect([...taken].sort((a, b) => a - b)).toEqual([61, 62, 99, 134, 238]);
  });

  test("places hidden enemy roles by where each champion is played most", () => {
    expect(mainRole(snapshot, 157)).toBe("TOP");
    expect(mainRole(snapshot, 1)).toBeNull();
    expect(likelyOpponent(select(), "MIDDLE", snapshot)).toBe(238);
    expect(likelyOpponent(select(), "TOP", snapshot)).toBe(62);
    expect(likelyOpponent(select(), "JUNGLE", snapshot)).toBeNull();
    const shown = select({ enemies: [player(5, { champion: 62, position: "MIDDLE" })] });
    expect(likelyOpponent(shown, "MIDDLE", snapshot), "a role the client shows wins").toBe(62);
  });

  const own = (champion: number, won: boolean, enemies: number[] = []): OwnGame => ({ champion, won, enemies });
  // Orianna 6W 4L, Ahri 2W 0L with both wins into Zed, Syndra 1W 3L.
  const mine = [
    ...Array.from({ length: 10 }, (_, i) => own(61, i < 6)),
    own(103, true, [238, 1]),
    own(103, true, [238, 2]),
    ...Array.from({ length: 4 }, (_, i) => own(134, i < 1)),
  ];

  test("ranks the player's own champions by their win rate and how much they play each, then fills from the role", () => {
    const picks = suggest(select({ enemies: [] }), snapshot, mine);
    expect(
      picks.map((p) => p.champion),
      "Orianna on ten games leads Ahri on two wins; Syndra, mostly lost on, comes last of theirs; then the role's best",
    ).toEqual([61, 103, 134, 238, 157]);
    expect(picks[0]).toEqual({ champion: 61, games: 10, wins: 6, versus: [], role: { games: 4000, wins: 2000 } });
    expect(picks[3], "a fill has no games of theirs").toEqual({
      champion: 238,
      games: 0,
      wins: 0,
      versus: [],
      role: { games: 6000, wins: 3000 },
    });
  });

  test("their record on a champion against an enemy the draft shows moves it, from three games", () => {
    const few = suggest(select(), snapshot, mine);
    expect(
      few.map((p) => p.champion),
      "two games into Zed are told and move nothing; Zed is taken, and Lux has too few games mid to fill",
    ).toEqual([61, 103, 134, 157]);
    expect(few[1]?.versus).toEqual([{ champion: 238, games: 2, wins: 2 }]);
    // Ahri 4W 2L, three of the wins into Zed: behind Orianna's ten games until the draft shows Zed.
    const met = [
      ...Array.from({ length: 10 }, (_, i) => own(61, i < 6)),
      ...Array.from({ length: 6 }, (_, i) => own(103, i < 4, i < 3 ? [238] : [])),
    ];
    expect(suggest(select({ enemies: [] }), snapshot, met).map((p) => p.champion)).toEqual([61, 103, 134, 238, 157]);
    expect(suggest(select(), snapshot, met).map((p) => p.champion)).toEqual([103, 61, 134, 157]);
  });

  test("only their latest hundred games in the role count", () => {
    const old = [
      ...Array.from({ length: 100 }, (_, i) => own(61, i % 2 === 0)),
      ...Array.from({ length: 5 }, () => own(134, true)),
    ];
    const picks = suggest(select({ enemies: [] }), snapshot, old);
    expect(picks[0]).toMatchObject({ champion: 61, games: 100, wins: 50 });
    expect(picks.find((p) => p.champion === 134)?.games, "Syndra, last played before those, only fills").toBe(0);
  });

  test("reads the champion the player shows against each enemy and with each teammate of the draft", () => {
    const draft = select({
      allies: [
        player(0, { position: "TOP", champion: 99 }),
        player(1, { position: "MIDDLE", champion: 103, is_me: true }),
        player(2, { position: "JUNGLE", champion: 157 }),
        player(3, { position: "BOTTOM" }),
      ],
    });
    const ahri: Matchups = {
      champion: 103,
      role: "MIDDLE",
      patch: "16.23",
      rank: "ALL",
      // Zed is the likely lane opponent: the record in lane is the one told, not the one in any lane.
      opponents: [{ opponent: 238, games: 400, wins: 180 }],
      enemies: [
        { champion: 238, games: 900, wins: 500 },
        { champion: 62, games: 1000, wins: 580 },
      ],
      // Yasuo beside her on 40 games is too few to tell.
      allies: [
        { champion: 99, games: 800, wins: 456 },
        { champion: 157, games: 40, wins: 30 },
      ],
    };
    const read = readPick(draft, "MIDDLE", snapshot, 103, ahri);

    expect(read.usual).toBeCloseTo(0.51, 6);
    expect(read.records.map(({ edge, ...r }) => r)).toEqual([
      { champion: 238, games: 400, wins: 180, side: "enemy", lane: true },
      { champion: 62, games: 1000, wins: 580, side: "enemy", lane: false },
      { champion: 99, games: 800, wins: 456, side: "ally", lane: false },
    ]);
    expect(read.records.map((r) => r.edge?.toFixed(2))).toEqual(["-0.06", "0.07", "0.06"]);
    expect([read.hardest, read.best]).toEqual([238, 99]);

    // A lane record on too few games gives way to the one in any lane, and nothing stands out
    // when no enemy is under the usual win rate and no teammate over it.
    const even = readPick(draft, "MIDDLE", snapshot, 103, {
      ...ahri,
      opponents: [{ opponent: 238, games: 30, wins: 10 }],
      allies: [{ champion: 99, games: 800, wins: 400 }],
    });
    expect(even.records[0]).toMatchObject({ champion: 238, games: 900, lane: false });
    expect([even.hardest, even.best]).toEqual([null, null]);

    // Lux has too few games in the middle for a usual win rate: the records stand without it.
    const thin = readPick(draft, "MIDDLE", snapshot, 99, { ...ahri, champion: 99 });
    expect(thin.usual).toBeNull();
    expect(thin.records.map((r) => r.edge)).toEqual([null, null, null]);
    expect([thin.hardest, thin.best]).toEqual([null, null]);

    expect(readPick(draft, "MIDDLE", snapshot, 103, null).records).toEqual([]);
    expect(
      readPick(draft, "MIDDLE", snapshot, 103, { ...ahri, enemies: undefined, allies: undefined }).records,
    ).toEqual([{ champion: 238, games: 400, wins: 180, side: "enemy", lane: true, edge: expect.closeTo(-0.06, 6) }]);
  });

  test("leaves out the taken and modes without roles, and gives five at most", () => {
    const picks = suggest(select({ enemy_bans: [61] }), snapshot, mine);
    expect(
      picks.map((p) => p.champion),
      "Orianna banned",
    ).toEqual([103, 134, 157]);
    expect(suggest(select({ allies: [player(1, { is_me: true })] }), snapshot, mine)).toEqual([]);
    const even: StatsSnapshot = {
      ...snapshot,
      rows: [1, 2, 3, 4, 5, 6, 7].map((champion) => ({ champion, role: "MIDDLE", games: 1000, wins: 500 })),
    };
    expect(suggest(select({ enemies: [] }), even)).toHaveLength(5);
  });

  // A patch a few thousand games old: nothing has the games for a win rate yet.
  const thin: StatsSnapshot = {
    patch: "16.23",
    rank: "ALL",
    total_matches: 2_000,
    bans: [
      [238, 600],
      [157, 500],
      [61, 90],
      [134, 0],
    ],
    rows: [
      { champion: 103, role: "MIDDLE", games: 60, wins: 33 },
      { champion: 61, role: "MIDDLE", games: 40, wins: 30 },
      { champion: 134, role: "MIDDLE", games: 30, wins: 15 },
      { champion: 238, role: "MIDDLE", games: 80, wins: 40 },
      { champion: 157, role: "MIDDLE", games: 20, wins: 10 },
      { champion: 157, role: "TOP", games: 45, wins: 22 },
      { champion: 99, role: "MIDDLE", games: 4, wins: 3 },
      { champion: 99, role: "UTILITY", games: 70, wins: 35 },
    ],
  };

  test("fills on a thin patch without a win rate, with the most played of those whose main role it is", () => {
    const open = select({ enemies: [] });
    const picks = suggest(open, thin);
    expect(
      picks.map((p) => [p.champion, p.role]),
      "mid is not the main role of Lux or Yasuo",
    ).toEqual([
      [238, null],
      [103, null],
      [61, null],
      [134, null],
    ]);
    expect(
      suggest(open, thin, [own(99, true)]).map((p) => p.champion),
      "a champion of theirs still leads",
    ).toEqual([99, 238, 103, 61, 134]);
    const mixed = { ...thin, rows: [...thin.rows, { champion: 1, role: "MIDDLE" as const, games: 400, wins: 180 }] };
    expect(
      suggest(open, mixed).map((p) => p.champion),
      "a fill with a win rate comes first",
    ).toEqual([1, 238, 103, 61, 134]);
  });

  test("suggests the lane's proven bans, then its most banned champions when too few are proven", () => {
    const banning = select({ enemies: [] });
    const banSuggestions = (...args: Parameters<typeof suggestBans>) => suggestBans(...args).map((b) => b.champion);
    // With Ahri shown as the plan: Yasuo, whom she wins 44% against, then the lane's own; an opponent
    // on few games, one she does as well against as usual, and another champion's records say nothing.
    const planning = { ...banning, allies: [player(0, { position: "MIDDLE", is_me: true, champion: 103 })] };
    const lane = matchups(103, [
      { opponent: 157, games: 300, wins: 132 },
      { opponent: 61, games: 40, wins: 10 },
      { opponent: 238, games: 900, wins: 455 },
    ])[1];
    expect(suggestBans(planning, snapshot, undefined, lane).slice(0, 2)).toEqual([
      { champion: 157, reason: { kind: "counter", mine: 103, games: 300, wins: 132 } },
      { champion: 134, reason: { kind: "lane" } },
    ]);
    expect(
      suggestBans(planning, snapshot, undefined, { ...lane, champion: 61 }).map((b) => b.reason.kind),
    ).not.toContain("counter");
    expect(banSuggestions(banning, snapshot), "best proven win rate first").toEqual([134, 103, 238, 61, 157]);
    expect(banSuggestions(banning, thin), "Yasuo is a top laner here, Syndra is never banned").toEqual([238, 61]);
    const hovered = select({
      enemies: [],
      allies: [player(0, { banning: 238 }), player(1, { position: "MIDDLE", is_me: true })],
    });
    expect(banSuggestions(hovered, thin), "a teammate already hovers Zed").toEqual([61]);
    const one = { ...thin, rows: [...thin.rows, { champion: 1, role: "MIDDLE" as const, games: 300, wins: 170 }] };
    expect(banSuggestions(banning, one), "the proven one leads").toEqual([1, 238, 61]);
  });

  test("puts the player's own bans first: the ones they ban most, then the lane opponents they lose to", () => {
    const banning = select({ enemies: [] });
    const own = {
      // Yasuo twice and last, Zed twice, Lux once.
      banned: [238, 99, 157, 238, 157],
      against: [
        { champion: 61, won: false },
        { champion: 61, won: false },
        { champion: 61, won: true },
        { champion: 134, won: false },
        { champion: 103, won: true },
        { champion: 103, won: false },
        { champion: 103, won: false },
        { champion: 103, won: false },
      ],
    };
    expect(suggestBans(banning, snapshot, own)).toEqual([
      { champion: 157, reason: { kind: "usual", times: 2 } },
      { champion: 238, reason: { kind: "usual", times: 2 } },
      { champion: 103, reason: { kind: "record", wins: 1, losses: 3 } },
      { champion: 61, reason: { kind: "record", wins: 1, losses: 2 } },
      { champion: 134, reason: { kind: "lane" } },
    ]);
    // The player hovers Yasuo, their usual ban: it stays named. A teammate hovering Zed takes Zed off.
    const hovering = select({
      enemies: [],
      allies: [player(0, { banning: 238 }), player(1, { position: "MIDDLE", is_me: true, banning: 157 })],
    });
    expect(suggestBans(hovering, snapshot, own).map((b) => b.champion)).toEqual([157, 103, 61, 134]);
    expect(
      suggestBans(select({ enemies: [], ally_bans: [157, 238] }), snapshot, own).map((b) => [
        b.champion,
        b.reason.kind,
      ]),
      "what is banned gives way: Orianna lost to twice, then the lane's best",
    ).toEqual([
      [103, "record"],
      [61, "record"],
      [134, "lane"],
    ]);
  });

  test("notices a ban landing on the champion the player had selected, until they select another", () => {
    const me = (overrides: Partial<ChampSelectPlayer>) => [
      player(1, { position: "MIDDLE", is_me: true, ...overrides }),
    ];
    let seen = followSelection(undefined, select({ allies: me({ champion: 103, pick: "intent" }) }));
    expect(seen).toEqual({ selected: 103, banned: null });
    seen = followSelection(seen, select({ allies: me({ champion: 103, pick: "intent" }), ally_bans: [61] }));
    expect(seen, "another ban changes nothing").toEqual({ selected: 103, banned: null });
    seen = followSelection(seen, select({ allies: me({ champion: 103, pick: "intent" }), enemy_bans: [103] }));
    expect(seen, "the client may keep showing the banned champion").toEqual({ selected: null, banned: 103 });
    seen = followSelection(seen, select({ allies: me({}), enemy_bans: [103] }));
    expect(seen).toEqual({ selected: null, banned: 103 });
    seen = followSelection(seen, select({ allies: me({ champion: 61, pick: "hovering" }), enemy_bans: [103] }));
    expect(seen, "a new selection ends it").toEqual({ selected: 61, banned: null });

    const joined = followSelection(
      undefined,
      select({ allies: me({ champion: 103, pick: "hovering" }), enemy_bans: [103] }),
    );
    expect(joined, "a ban from before Crit was watching is no news").toEqual({ selected: null, banned: null });
    const locked = followSelection(
      { selected: 103, banned: null },
      select({ allies: me({ champion: 103, pick: "locked" }) }),
    );
    expect(locked, "a locked pick cannot be banned").toEqual({ selected: null, banned: null });
  });
});
