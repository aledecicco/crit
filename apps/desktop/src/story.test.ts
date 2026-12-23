import { describe, expect, it } from "vitest";
import {
  fightsText,
  fightText,
  happenedText,
  laneText,
  listed,
  objective,
  type Swing,
  story,
  summary,
  swings,
  swingText,
  takes,
} from "./story";
import { events, kills, minute, timeline } from "./testing/timelines";
import type { TimelineEvent } from "./types";

const monster = (at: number, name: string, ours: boolean): TimelineEvent => ({
  kind: "monster",
  at,
  monster: name,
  ours,
});
const tower = (at: number, ours: boolean): TimelineEvent => ({ kind: "building", at, ours });
/** A lead that holds `gold` from the end of each minute named, 0 before the first. */
const lead = (steps: [number, number][], minutes = 30) =>
  Array.from({ length: minutes }, (_, i) => steps.filter(([m]) => m <= i + 1).at(-1)?.[1] ?? 0);

describe("swings", () => {
  it("finds the minutes the gold moved most, apart from each other, in the order they came", () => {
    const t = timeline({
      gold_lead: lead([
        [5, 500],
        [8, 2_600],
        [20, 2_400],
        [22, -900],
      ]),
      events: [
        ...events("kill", 7, 2),
        ...events("assist", 7),
        tower(7.5 * 60_000, true),
        ...events("death", 21, 2),
        monster(21.5 * 60_000, "BARON_NASHOR", false),
        tower(21.6 * 60_000, false),
      ],
    });
    const found = swings(t);
    expect(found.map((s) => [s.from, s.to, s.change])).toEqual([
      [6, 8, 2_100],
      [20, 22, -3_300],
    ]);
    expect(swingText(found[0] as never)).toBe("Your team gained 2,100 gold on the enemy.");
    expect(happenedText((found[0] as never as { happened: never }).happened)).toEqual([
      "You got 2 kills and an assist.",
      "Your team took a tower.",
    ]);
    expect(swingText(found[1] as never)).toBe("The enemy gained 3,300 gold on your team.");
    expect(happenedText((found[1] as never as { happened: never }).happened)).toEqual([
      "You died 2 times.",
      "The enemy took Baron and a tower.",
    ]);
  });

  it("tells at most three, and none in a game the gold never moved in", () => {
    expect(swings(timeline())).toEqual([]);
    const jumpy = timeline({
      gold_lead: lead([
        [3, 2_000],
        [6, 0],
        [9, 2_000],
        [12, 0],
        [15, 2_500],
      ]),
    });
    expect(swings(jumpy)).toHaveLength(3);
  });
});

describe("story", () => {
  it("reads the lane at ten minutes against the lane opponent", () => {
    const me = Array.from({ length: 30 }, (_, i) => ({ ...minute((i + 1) * 7, (i + 1) * 400), level: 7 }));
    const opponent = Array.from({ length: 30 }, (_, i) => ({ ...minute((i + 1) * 8, (i + 1) * 358), level: 6 }));
    const s = story(timeline({ me, opponent }), []);
    expect(s.lane).toEqual({ gold: 420, cs: -10, level: 1, verdict: "ahead" });
    expect(s.lane && laneText(s.lane)).toBe("420 gold ahead, 10 CS behind, 1 level ahead");
    expect(story(timeline({ opponent: [] }), []).lane).toBeNull();
  });

  it("names the deaths the enemy followed with an objective inside a minute", () => {
    const s = story(
      timeline({
        events: [
          ...events("death", 10),
          ...events("death", 18),
          monster(18.5 * 60_000, "DRAGON", false),
          monster(18.9 * 60_000, "DRAGON", true),
          monster(25 * 60_000, "BARON_NASHOR", false),
        ],
      }),
      [],
    );
    expect(s.costly).toEqual([{ at: 1_080, lost: ["a dragon"] }]);
  });

  it("puts the player's numbers beside the middle of their other games on the champion, from five games", () => {
    const game = (id: string, goldAtTen: number, deaths: number, champion = 103) =>
      timeline({
        match_id: id,
        champion,
        me: Array.from({ length: 30 }, (_, i) => minute((i + 1) * 7, i === 9 ? goldAtTen : (i + 1) * 300)),
        events: events("death", 12, deaths),
      });
    const others = [3_000, 3_100, 3_200, 3_300, 3_400].map((g, i) => game(`m${i}`, g, i));
    const mine = game("mine", 3_650, 5);
    expect(story(mine, [...others, mine, game("other", 9_000, 9, 1)]).usual).toEqual([
      { label: "Gold at 10:00", yours: 3_650, usual: 3_200, more: true },
      { label: "Gold at 15:00", yours: 4_500, usual: 4_500, more: true },
      { label: "CS at 15:00", yours: 105, usual: 105, more: true },
      { label: "Deaths", yours: 5, usual: 2, more: false },
    ]);
    expect(story(mine, others.slice(0, 4)).usual).toEqual([]);
  });

  it("sums the game up from its largest lead or deficit and its result", () => {
    const comeback = story(
      timeline({
        gold_lead: lead([
          [10, -3_200],
          [25, 1_000],
        ]),
      }),
      [],
    );
    expect(summary(comeback, true)).toBe("You won from 3,200 gold behind at 10:00.");
    const thrown = story(
      timeline({
        gold_lead: lead([
          [17, 3_100],
          [25, -500],
        ]),
      }),
      [],
    );
    expect(summary(thrown, false)).toBe("You lost from 3,100 gold ahead at 17:00.");
    expect(summary(story(timeline({ gold_lead: lead([[17, 3_100]]) }), []), true)).toBe(
      "Your team led by up to 3,100 gold, at 17:00.",
    );
    expect(summary(story(timeline({ gold_lead: lead([[12, -2_000]]) }), []), false)).toBe(
      "Your team trailed by up to 2,000 gold, at 12:00.",
    );
    expect(summary(story(timeline(), []), true)).toBeNull();
  });
});

describe("listed", () => {
  it("counts what repeats and joins the rest", () => {
    expect(listed(["a dragon", "a dragon", "Baron", "a tower"])).toBe("2 dragons, Baron and a tower");
    expect(listed(["an epic monster"])).toBe("an epic monster");
    expect(listed([true, false, true].map((inhibitor) => objective({ kind: "building", inhibitor })))).toBe(
      "2 inhibitors and a tower",
    );
    expect(listed([])).toBe("");
  });
});

describe("fights", () => {
  const t = timeline({
    gold_lead: lead([
      [5, 500],
      [8, 2_600],
    ]),
    kills: [
      ...kills(6.5 * 60, [true, true, true, false], { mine: true }),
      ...kills(7.5 * 60, [true, false, true, false]),
      ...kills(20 * 60, [false, false, false]),
    ],
  });

  it("are told in the turning point they began in, after the player's own part", () => {
    const [swing] = swings(t);
    expect(swing?.happened.fights.map((f) => f.at)).toEqual([390_000, 450_000]);
    expect(happenedText({ ...(swing as Swing).happened, kills: 1, lost: ["a tower"] })).toEqual([
      "You got a kill.",
      "Your team won a fight, 3 kills for 1.",
      "A fight went 2 kills each.",
      "The enemy took a tower.",
    ]);
    expect(
      happenedText({
        kills: 0,
        assists: 0,
        deaths: 0,
        taken: [],
        lost: [],
        stole: ["Baron"],
        robbed: ["a dragon"],
        fights: [{ at: 0, end: 0, ours: 0, theirs: 3, mine: false }],
      }),
    ).toEqual(["The enemy won a fight, 3 kills for none.", "Your team stole Baron.", "The enemy stole a dragon."]);
  });

  it("are counted over the game: how many the team won and how many the player was in", () => {
    const told = story(t, []);
    expect(told.fights).toEqual({ all: 3, won: 1, lost: 1, mine: 1, lostWithout: 1 });
    expect(told.fought.map((f) => f.at)).toEqual([390_000, 450_000, 1_200_000]);
    expect(fightsText(told.fights)).toBe(
      "Your team won 1 of the game's 3 fights, and you were in 1 of them. It lost 1 you were not in.",
    );
    expect(fightsText({ all: 2, won: 2, lost: 0, mine: 2, lostWithout: 0 })).toBe(
      "Your team won 2 of the game's 2 fights, and you were in all of them.",
    );
    expect(fightsText({ all: 4, won: 0, lost: 4, mine: 0, lostWithout: 4 })).toBe(
      "Your team won 0 of the game's 4 fights, and you were in none of them. It lost 4 you were not in.",
    );
    expect(fightsText({ all: 1, won: 1, lost: 0, mine: 1, lostWithout: 0 }), "one fight is no tally").toBeNull();
    expect(story(timeline({ kills: null }), []).fights.all, "a game kept before every kill was").toBe(0);
  });
});

describe("takes", () => {
  const dragon = (minute: number, ours: boolean, kind?: string, stolen?: boolean): TimelineEvent => ({
    kind: "monster",
    at: minute * 60_000,
    monster: "DRAGON",
    ours,
    dragon: kind,
    stolen,
  });

  it("names the fourth elemental dragon a team takes as its soul, by its element, and never the Elder", () => {
    const t = timeline({
      events: [
        dragon(30, true, "ELDER_DRAGON"),
        dragon(5, true, "FIRE_DRAGON"),
        dragon(10, false, "AIR_DRAGON"),
        dragon(15, true, "WATER_DRAGON"),
        dragon(20, true, "EARTH_DRAGON"),
        dragon(25, true, "EARTH_DRAGON", true),
        tower(26 * 60_000, false),
        { kind: "building", at: 27 * 60_000, ours: true, inhibitor: true },
        monster(28 * 60_000, "BARON_NASHOR", false),
      ],
    });
    expect(takes(t).map((take) => [take.at / 60_000, take.ours, take.glyph, take.name, take.stolen])).toEqual([
      [5, true, "monster", "a dragon", false],
      [10, false, "monster", "a dragon", false],
      [15, true, "monster", "a dragon", false],
      [20, true, "monster", "a dragon", false],
      [25, true, "monster", "the Mountain Soul", true],
      [26, false, "tower", "a tower", false],
      [27, true, "inhibitor", "an inhibitor", false],
      [28, false, "monster", "Baron", false],
      [30, true, "monster", "the Elder Dragon", false],
    ]);
    // A record kept before dragons were told apart still counts to four.
    const plain = timeline({ events: [1, 2, 3, 4].map((minute) => dragon(minute, false)) });
    expect(takes(plain).at(-1)?.name).toBe("the dragon soul");
  });

  it("tells a soul and a steal in the turning point they fell in, and a steal after a death as lost", () => {
    const t = timeline({
      gold_lead: lead([[24, 2_000]]),
      events: [
        ...[5, 10, 15].map((minute) => dragon(minute, true, "FIRE_DRAGON")),
        dragon(23, true, "FIRE_DRAGON"),
        { ...monster(23.5 * 60_000, "BARON_NASHOR", true), stolen: true } as TimelineEvent,
        ...events("death", 27),
        { ...monster(27.5 * 60_000, "BARON_NASHOR", false), stolen: true } as TimelineEvent,
      ],
    });
    const told = story(t, []);
    expect(happenedText((told.swings[0] as Swing).happened)).toEqual([
      "Your team took the Infernal Soul.",
      "Your team stole Baron.",
    ]);
    expect(told.costly).toEqual([{ at: 27 * 60, lost: ["Baron"] }]);
    expect(fightText({ at: 0, end: 0, ours: 2, theirs: 2, mine: true })).toBe("A fight went 2 kills each.");
  });
});
