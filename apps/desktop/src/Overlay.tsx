import type { JSX } from "@solidjs/web";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { createSignal, For, onCleanup, Show } from "solid-js";
import { fetchSettings, onOverlay, onOverlayHeld, onSettings } from "./api";
import { FULL_CLEAR, preciseClock } from "./clear";
import { maxOrder } from "./experiments";
import { clock, whole } from "./format";
import { ItemIcon } from "./GameIcons";
import { progressParts, STATE_LABEL } from "./goals";
import { Icon } from "./icons";
import { useLean } from "./lean";
import { verdict } from "./review";
import { DEFAULT_PREFS, REST_OPACITY } from "./settings";
import { share } from "./share";
import { advance, type Queued, shownSpikes, spikeKey } from "./spikeQueue";
import type { GoalProgress, Overlay as OverlayData, Spike } from "./types";
import { WIDGETS, type Widget } from "./widgets";

export { WIDGETS, type Widget };

/**
 * One widget of the in-game overlay. Together they only repeat the build picked before the game,
 * the player's own numbers and what the Tab scoreboard shows of the lane opponent. Each stays faint
 * and lets the mouse through, until Tab holds it forward and it can be dragged. A widget with
 * nothing to say shows nothing, and only its name while Tab is held, so it can still be placed.
 * How faint it stays is the player's setting.
 */
export function Overlay(props: { widget: Widget }) {
  const [overlay, setOverlay] = createSignal<OverlayData | null>(null);
  const [held, setHeld] = createSignal(false);
  const [prefs, setPrefs] = createSignal(DEFAULT_PREFS);
  // The spikes widget has room for two: more than that wait their turn in a queue, which moves on
  // each time the game is told again and each second between.
  const [queue, setQueue] = createSignal<Queued[]>([]);
  const queued = props.widget === "spikes";
  let standing: Spike[] = [];
  const turn = () => setQueue((before) => share(before, advance(before, standing, Date.now())));
  if (queued) {
    const ticking = setInterval(turn, 1000);
    onCleanup(() => clearInterval(ticking));
  }
  const stops = [
    onOverlay((o) => {
      setOverlay((before) => share(before, o));
      standing = o?.spikes ?? [];
      if (queued) turn();
    }),
    onOverlayHeld(setHeld),
    onSettings(setPrefs),
  ];
  fetchSettings().then(
    (p) => p && setPrefs(p),
    () => {},
  );
  onCleanup(() => stops.forEach((stop) => void stop.then((unlisten) => unlisten())));

  const drag = (event: MouseEvent) => {
    if (held() && event.button === 0) void getCurrentWindow().startDragging();
  };
  const Lines = {
    pace: Pace,
    lane: Lane,
    jungle: Jungle,
    build: Build,
    spikes: Spikes,
    // The recap is the player's to turn off.
    death: (p: { o: OverlayData; spikes: Spike[] }) => (
      <Show when={prefs().death_recap}>
        <Death o={p.o} />
      </Show>
    ),
  }[props.widget];

  return (
    <Show when={overlay()}>
      {(o) => (
        <section
          class={{ overlay: true, held: held(), alert: queued && queue().length > 0 }}
          style={{ "--rest": String(REST_OPACITY[prefs().overlay_rest]) }}
          aria-label={WIDGETS[props.widget]}
          onMouseDown={drag}
        >
          <Lines o={o()} spikes={shownSpikes(queue())} />
        </section>
      )}
    </Show>
  );
}

/**
 * The player's own numbers, the same rows all game: gold earned (against the usual while there is
 * one to stand against), CS a minute, the focus goal when one is set, CS (against the usual
 * likewise) and vision (against their own usual once lanes settle). Gold leads: the game tells it to
 * the coin, and CS only in tens. Its row has room for the gap alone, which says what is expected.
 */
function Pace(props: { o: OverlayData }) {
  return (
    <>
      <Show when={props.o.gold}>
        {(gold) => (
          <Line class="earned" label="Gold">
            <b>{whole(gold().earned)}</b>
            <Show when={gold().expected}>
              {(expected) => (
                <>
                  {" "}
                  <Gap by={gold().earned - expected()} side={gold().standing ?? "even"} />
                </>
              )}
            </Show>
          </Line>
        )}
      </Show>
      <Line class="cs" label="CS/min">
        <b>{props.o.cs_per_minute.toFixed(1)}</b>
      </Line>
      <Show when={props.o.goal}>{(goal) => <GoalLine goal={goal()} />}</Show>
      <Show
        when={props.o.pace}
        fallback={
          <Line class="pace" label="CS">
            <b>{props.o.cs}</b>
          </Line>
        }
      >
        {(pace) => {
          const expected = () => Math.round(pace().typical.mid);
          return (
            <Line class="pace" label="CS">
              <b>{pace().cs}</b> <Gap by={pace().cs - expected()} side={pace().standing} />{" "}
              <span class="dim">expected {expected()}</span>
            </Line>
          );
        }}
      </Show>
      <Show when={props.o.vision}>
        {(vision) => (
          <Line class="vision" label="Vision">
            <b>{vision().score}</b>
            <Show when={vision().usual}>
              {(usual) => {
                const mark = () => Math.round(usual().typical.mid);
                return (
                  <>
                    {" "}
                    <Gap by={vision().score - mark()} side={usual().standing} /> <span class="dim">usual {mark()}</span>
                  </>
                );
              }}
            </Show>
          </Line>
        )}
      </Show>
    </>
  );
}

/**
 * The death recap, a widget of its own that is only there while the player is dead: the respawn,
 * who killed them and what the scoreboard showed around it.
 */
function Death(props: { o: OverlayData }) {
  const lean = useLean();
  return (
    <Show when={props.o.dead}>
      {(dead) => (
        <>
          <Line class="respawn" label="Respawn">
            <b>{clock(Math.ceil(dead().respawn))}</b>
          </Line>
          <Show when={dead().death}>
            {(death) => {
              // The review's own reading of the death, so the overlay and the review never disagree:
              // who, the one reason it is put down to, and what to do about it.
              const why = () => verdict(death(), () => dead().killer ?? "", { lean: lean(death()) });
              return (
                <>
                  <Line class="killer" label="Killed by">
                    <b>{dead().killer ?? "Turret or monster"}</b>
                  </Line>
                  <Show when={why()}>
                    {(v) => (
                      <Line class="why" label="Why">
                        <b>{v().reason}</b>
                      </Line>
                    )}
                  </Show>
                </>
              );
            }}
          </Show>
          <Show when={DEATH_GOALS.has(props.o.goal?.goal.kind) && props.o.goal}>
            {(goal) => <GoalLine goal={goal()} />}
          </Show>
        </>
      )}
    </Show>
  );
}

/**
 * The lane, the same rows all game: the player's level and CS against the lane opponent's, as the
 * Tab scoreboard shows them; for a jungler the level alone. Nothing else ever takes a row here.
 */
function Lane(props: { o: OverlayData }) {
  return (
    <Show when={props.o.opponent}>
      {(rival) => {
        const levels = () => props.o.level - rival().level;
        return (
          <>
            <Line class="rival" label="Level">
              <b>{props.o.level}</b> <Gap by={levels()} side={sideOf(levels())} />{" "}
              <span class="dim">
                <span>{rival().champion}</span> {rival().level}
              </span>
            </Line>
            {/* The game tells only part of an enemy jungler's CS, so a jungler has no CS row here: their CS against the expected is in Your numbers. */}
            <Show when={rival().cs}>
              {(theirs) => {
                const cs = () => props.o.cs - theirs();
                return (
                  <Line class="rival-cs" label="Lane CS">
                    {/* The game counts CS in tens and Crit counts on between them: a gap under ten says neither is ahead. */}
                    <b>{props.o.cs}</b> <Gap by={cs()} side={Math.abs(cs()) < 10 ? "even" : sideOf(cs())} />{" "}
                    <span class="dim">
                      <span>{rival().champion}</span> {theirs()}
                    </span>
                  </Line>
                );
              }}
            </Show>
          </>
        );
      }}
    </Show>
  );
}

/**
 * The jungle, for junglers only: the first clear, each camp's time as it falls, then the clear's
 * own time, which stays a minute. After that the widget has nothing to say and is gone.
 */
function Jungle(props: { o: OverlayData }) {
  return (
    <Show when={props.o.clear}>
      {(split) => (
        <Line class="clear" label="First clear">
          <Show
            when={split().camp > 0}
            fallback={
              <Show when={!split().over} fallback={<b class="none">–</b>}>
                <b>0/{FULL_CLEAR}</b>
                <Show when={split().goal}>
                  {(goal) => (
                    <>
                      {" "}
                      <span class="dim">best {preciseClock(goal())}</span>
                    </>
                  )}
                </Show>
              </Show>
            }
          >
            <b>{preciseClock(split().at)}</b>
            <Show when={split().best}>
              {(best) => {
                const ahead = () => Math.round((best() - split().at) * 10) / 10;
                return (
                  <>
                    {" "}
                    <Gap by={ahead()} side={sideOf(ahead())} unit="s" />
                  </>
                );
              }}
            </Show>
            <Show when={split().camp < FULL_CLEAR}>
              {" "}
              <span class="dim">
                {split().camp}/{FULL_CLEAR}
              </span>
            </Show>
          </Show>
        </Line>
      )}
    </Show>
  );
}

/**
 * Power spikes, and only those: for a while after an enemy finishes a legendary item or reaches a
 * level their ultimate comes or grows at, the lane opponent's first, who, then what, each on a labelled line. Empty
 * the rest of the game. A spike keeps its rows while it stands, so it lands once, not each second.
 * The widget's window has room for two: `spikes` are the ones whose turn it is (spikeQueue.ts).
 */
function Spikes(props: { o: OverlayData; spikes: Spike[] }) {
  return (
    <For each={props.spikes} keyed={spikeKey}>
      {(spike) => (
        <>
          <Line class="spike" label="Spike">
            <b>{spike().champion}</b>
            <Show when={spikeEarly(spike())}>{(early) => <span class="early">{early()}</span>}</Show>
          </Line>
          <Show
            when={spikeItem(spike())}
            fallback={
              <Line class="spike-what" label="Reached">
                <b>Level {spikeLevel(spike())}</b>{" "}
                <span class="dim">{spikeLevel(spike()) === 6 ? "ultimate" : "ultimate up"}</span>
              </Line>
            }
          >
            {(item) => (
              <Line class="spike-what" label="Finished">
                <ItemIcon item={item()} version={props.o.version} size={24} decorative tip={false} />
                <b>{item().name}</b>
              </Line>
            )}
          </Show>
        </>
      )}
    </For>
  );
}

/** The build picked before the game: the skill to level, the next item as the shop prices it, the path. */
function Build(props: { o: OverlayData }) {
  const nextItem = () => props.o.items.find((i) => !i.owned)?.item.id;
  return (
    <>
      <Show when={props.o.next_skill}>
        {(skill) => (
          <>
            <Line class={skill().now ? "skill now" : "skill"} label={skill().now ? "Level up" : "Next level"}>
              <kbd>{skill().ability}</kbd>
            </Line>
            <Line class="max" label="Max">
              <b>{maxOrder(props.o.skill_order).join(" › ")}</b>
            </Line>
          </>
        )}
      </Show>
      <Show when={props.o.next_item}>
        {(next) => (
          <>
            <Show when={props.o.items.find((i) => !i.owned)}>
              {(entry) => (
                <Line class="next-item" label="Next item">
                  <ItemIcon item={entry().item} version={props.o.version} size={24} decorative tip={false} />
                  <b>{entry().item.name}</b>
                </Line>
              )}
            </Show>
            <Line class={next().gold ? "gold" : "gold ready"} label="Gold">
              {next().gold ? (
                <>
                  <b>{whole(next().gold)}</b> <span class="dim">to go</span>
                </>
              ) : (
                <b>In hand</b>
              )}
            </Line>
            <Show when={next().parts.length > 0}>
              <ol class="parts" aria-label="Its parts">
                <For each={next().parts} keyed={false}>
                  {(part) => (
                    <li class={{ held: part().price === null, affordable: part().affordable }}>
                      <ItemIcon item={part().item} version={props.o.version} size={20} />
                      <Show when={part().price}>{(price) => <b>{whole(price())}</b>}</Show>
                    </li>
                  )}
                </For>
              </ol>
            </Show>
          </>
        )}
      </Show>
      <ol class="path" aria-label="Build path">
        <For each={props.o.items} keyed={false}>
          {(entry) => (
            <li class={{ owned: entry().owned, next: entry().item.id === nextItem() }}>
              <ItemIcon item={entry().item} version={props.o.version} size={28} />
            </li>
          )}
        </For>
      </ol>
    </>
  );
}

/** Focus goals about deaths, which the death recap keeps. */
const DEATH_GOALS = new Set<GoalProgress["goal"]["kind"] | undefined>(["deaths", "deaths_before_ten"]);

/**
 * One line of the overlay, read in a glance: a label in the fixed first column, then a hero in Saira
 * caps, then at most a gap and a short dim detail.
 */
/**
 * What says a spike came early: by how long ahead of the usual, and for an ultimate without that,
 * that the player lacks the level still.
 */
const spikeEarly = (spike: Spike) => {
  if (spike.early !== null) return `${clock(spike.early)} early`;
  return spike.kind === "ultimate" && spike.ahead ? "Before you" : null;
};
const spikeItem = (spike: Spike) => (spike.kind === "item" ? spike.item : null);
const spikeLevel = (spike: Spike) => (spike.kind === "item" ? null : spike.level);

function Line(props: { class: string; label: string; children: JSX.Element }) {
  return (
    <p class={props.class}>
      <span class="label">{props.label}</span> {props.children}
    </p>
  );
}

/** The focus goal, its state as the label in the side colours. */
function GoalLine(props: { goal: GoalProgress }) {
  const parts = () => progressParts(props.goal);
  return (
    <Line class={`goal ${props.goal.state}`} label={STATE_LABEL[props.goal.state]}>
      <b>{parts().value}</b>
      <Show when={parts().detail}>
        {(detail) => (
          <>
            {" "}
            <span class="dim">{detail()}</span>
          </>
        )}
      </Show>
    </Line>
  );
}

type Side = "ahead" | "behind" | "even";

/** The side a gap falls on by its sign alone. */
const sideOf = (by: number): Side => (by > 0 ? "ahead" : by < 0 ? "behind" : "even");

/**
 * How far the player is from a mark, `by` above it or below: ahead with an up arrow, behind with a
 * down arrow, in the side colours; even signed and uncoloured, an equals mark when level. Colour is never
 * the only signal.
 */
function Gap(props: { by: number; side: Side; unit?: "s" }) {
  const amount = () => {
    const n = Math.abs(props.by);
    return props.unit === "s" ? `${n.toFixed(1)} s` : whole(n);
  };
  return (
    <b class={["gap", props.side]}>
      <Show
        when={props.side !== "even"}
        fallback={
          <Show when={props.by !== 0} fallback={<Icon name="equal" size={12} label="even" />}>
            {`${props.by > 0 ? "+" : "−"}${amount()}`}
          </Show>
        }
      >
        <Icon name={props.side === "ahead" ? "up" : "down"} size={12} label={props.side} />
        {amount()}
      </Show>
    </b>
  );
}
