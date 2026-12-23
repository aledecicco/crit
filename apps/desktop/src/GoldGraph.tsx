import { createEffect, createMemo, createSignal, createUniqueId, For, onCleanup, Show } from "solid-js";
import { plot } from "./chart";
import { clock } from "./format";
import { goldGraph, leadAt, leadText, type Mark, type Pin, pins } from "./gold";
import { Icon } from "./icons";
import { LineChart } from "./LineChart";
import { TipCard, tip } from "./Tooltip";
import type { PlayerTimeline } from "./types";

const BOX = { width: 600, height: 220 };
/** Room over the highest point and under the lowest, where each is written. */
const PAD = 34;
/** Minutes between the times written under the chart. */
const EVERY = 5;
/** Gold a lead reaches before its most is written beside the chart. */
const WRITTEN = 500;

/** How near the pointer comes to a point, in pixels, before the reading stands on it. */
const SNAP = 6;

/** 4,230 as 4.2K. */
const thousands = (gold: number) => `${(Math.abs(gold) / 1000).toFixed(1)}K`;
/** A change in the gold as the player's team saw it: +1.6K, −0.9K. */
const moved = (gold: number) => `${gold < 0 ? "−" : "+"}${thousands(gold)}`;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** From a turning point to its words, and between two rows of words. */
const STEM = 12;
const ROW_GAP = 4;
/** Room kept clear around anything written. */
const CLEAR = 3;

const overlap = (a: Box, b: Box) =>
  a.x < b.x + b.w + CLEAR && b.x < a.x + a.w + CLEAR && a.y < b.y + b.h + CLEAR && b.y < a.y + a.h + CLEAR;

/**
 * Puts each turning point's words where they cover nothing: over the point for the player's team
 * and under it for the enemy when that is free, else a row further out, else the other side, kept
 * inside the plot. The heaviest turn chooses first; the peaks and every point stand where they are.
 */
function settle(plot: HTMLElement) {
  const frame = plot.getBoundingClientRect();
  if (frame.width === 0) return;
  const within = (el: Element): Box => {
    const r = el.getBoundingClientRect();
    return { x: r.left - frame.left, y: r.top - frame.top, w: r.width, h: r.height };
  };
  const taken = [...plot.querySelectorAll(".peak, .pin")].map(within);
  const turned = [...plot.querySelectorAll<HTMLElement>(".pin.turned")].sort(
    (a, b) => Number(b.dataset.weight) - Number(a.dataset.weight),
  );
  for (const pin of turned) {
    const flag = pin.querySelector<HTMLElement>(".flag");
    if (!flag) continue;
    const at = within(pin);
    const [w, h] = [flag.offsetWidth, flag.offsetHeight];
    const x = Math.min(Math.max(0, at.x + at.w / 2 - w / 2), frame.width - w);
    const sides = pin.classList.contains("theirs") ? [false, true] : [true, false];
    const tries = [0, 1, 2, 3].flatMap((row) =>
      sides.map((above) => {
        const stem = STEM + row * (h + ROW_GAP);
        return { above, stem, box: { x, y: above ? at.y - stem - h : at.y + at.h + stem, w, h } };
      }),
    );
    const free = (box: Box) => box.y >= 0 && box.y + h <= frame.height && !taken.some((other) => overlap(box, other));
    const own = taken.findIndex((box) => box.x === at.x && box.y === at.y);
    const others = own < 0 ? [] : taken.splice(own, 1);
    const found = tries.find((t) => free(t.box)) ?? tries[0];
    taken.push(...others);
    if (!found) continue;
    pin.dataset.flag = found.above ? "above" : "below";
    pin.style.setProperty("--stem", `${found.stem}px`);
    flag.style.left = `${found.box.x - at.x}px`;
    flag.style.top = `${found.box.y - at.y}px`;
    flag.style.bottom = "auto";
    flag.style.transform = "none";
    taken.push(found.box);
  }
}

/**
 * The gold between the teams over one game, minute by minute: above the level line the player's
 * team led, below it the enemy. Every fight, objective, steal, soul and multikill is a point on the
 * line where it happened, and the few the gold moved most around are written there with how far it
 * moved. A rule follows the pointer along the line, second by second, with the time and the gold
 * there written over the chart; near a point it stands on the point, which says on hover what it
 * was, when, and where it left the gold.
 * A game known only from what it showed as it was played has the rows alone, over its length.
 * Nothing for a game with neither.
 */
export function GoldGraph(props: {
  timeline: PlayerTimeline;
  /** Told the second of the game a mark stands at, when the player picks it: its marks are then buttons. */
  onPick?: (at: number) => void;
}) {
  const graph = createMemo(() => goldGraph(props.timeline));
  const paint = createUniqueId();
  return (
    <Show when={graph()}>
      {(g) => {
        const across = (seconds: number) => `${(Math.min(seconds, g().end) / g().end) * 100}%`;
        /** The most one side led by, written over the point where it did; nothing for a lead too small to name. */
        const Peak = (peak: { side: "ally" | "enemy"; sign: 1 | -1 }) => {
          const most = () =>
            g().lead.reduce((best, point) => (point[1] * peak.sign > best[1] * peak.sign ? point : best));
          return (
            <Show when={most()[1] * peak.sign >= WRITTEN}>
              <span
                class={["peak", peak.side]}
                style={{ left: `${Math.min(97, Math.max(3, (most()[0] / g().end) * 100))}%` }}
              >
                {thousands(most()[1])}
              </span>
            </Show>
          );
        };
        /** Where the level line falls, as a share of the chart's height from its top. */
        const level = () => (plot(BOX, [g().lead], { rules: [0], pad: PAD }).rules[0] ?? BOX.height) / BOX.height;
        /** Where a lead sits in the plot, as a share of its height from the top, on the line's own scale. */
        const down = (lead: number) => {
          const values = [...g().lead.map(([, gold]) => gold), 0];
          const [low, high] = [Math.min(...values), Math.max(...values)];
          const y = BOX.height - PAD - ((lead - low) / (high - low || 1)) * (BOX.height - 2 * PAD);
          return `${(y / BOX.height) * 100}%`;
        };
        /** Keeps the turning points' words clear of each other as the game shown or the chart's width changes. */
        let plotted: HTMLElement | undefined;
        const run = () => plotted && settle(plotted);
        const watching = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(run);
        onCleanup(() => watching?.disconnect());
        createEffect(
          () => g(),
          () => queueMicrotask(run),
        );
        const settled = (plot: HTMLElement) => {
          plotted = plot;
          watching?.observe(plot);
        };
        const times = () =>
          Array.from({ length: Math.floor(g().end / 60 / EVERY) }, (_, i) => (i + 1) * EVERY * 60).filter(
            (at) => g().end - at >= 60,
          );
        /** The second of the game under the pointer: the point's own when the pointer is on or near one. */
        const [read, setRead] = createSignal<number | null>(null);
        const follow = (e: PointerEvent) => {
          const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
          if (box.width === 0) return;
          const at = Math.min(g().end, Math.max(0, ((e.clientX - box.left) / box.width) * g().end));
          const near = g()
            .marks.map((mark) => mark.at)
            .filter((mark) => (Math.abs(mark - at) / g().end) * box.width <= SNAP)
            .sort((a, b) => Math.abs(a - at) - Math.abs(b - at))[0];
          setRead(near ?? at);
        };
        /** What makes a mark a button, when the player can pick one. */
        const picks = (mark: Mark) =>
          props.onPick
            ? {
                role: "button" as const,
                tabindex: 0,
                onClick: () => props.onPick?.(mark.at),
                onKeyDown: (e: KeyboardEvent) => {
                  if (e.key !== "Enter" && e.key !== " ") return;
                  e.preventDefault();
                  props.onPick?.(mark.at);
                },
              }
            : {};
        /** What a point says on hover: what it was and when, the sentence of it, and how the gold moved around it. */
        const card = (pin: Pin) => (
          <TipCard class={`mark ${pin.mark.side}`} name={pin.mark.label} meta={clock(pin.mark.at)}>
            <p class="tip-text">{pin.mark.told}</p>
            <p class="tip-gold">
              <b class={pin.change < 0 ? "theirs" : "ours"}>{moved(pin.change)}</b> gold over the next two minutes
              <span>{leadText(Math.round(pin.lead))}</span>
            </p>
          </TipCard>
        );
        const Row = (row: { label: string; marks: Mark[] }) => (
          <Show when={row.marks.length > 0}>
            <ul class="gold-marks" aria-label={row.label}>
              <For each={row.marks}>
                {(mark) => (
                  <li
                    class={[mark.side, { pickable: props.onPick !== undefined }]}
                    style={{ left: across(mark.at) }}
                    ref={tip(() => mark.text)}
                    {...picks(mark)}
                  >
                    <span class="sr-only">{mark.text}</span>
                    <For each={mark.glyphs}>{(glyph) => <Icon name={glyph} size={16} />}</For>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        );
        return (
          <figure class="gold-graph" style={{ "--sides": `url(#${paint})` }}>
            <Show when={g().lead.length > 0}>
              <figcaption>
                <span class="ally">Your team ahead</span>
                <span class="enemy">Enemy ahead</span>
                <Show when={read() !== null}>
                  <output class="reading">
                    {clock(Math.floor(read() ?? 0))} · {leadText(Math.round(leadAt(g().lead, read() ?? 0)))}
                  </output>
                </Show>
              </figcaption>
              <div
                class="gold-plot"
                ref={settled}
                onPointerEnter={follow}
                onPointerMove={follow}
                onPointerLeave={() => setRead(null)}
              >
                <LineChart
                  class="gold-lines"
                  width={BOX.width}
                  height={BOX.height}
                  stretch
                  pad={PAD}
                  lines={[
                    { class: "lead", points: g().lead },
                    { class: "area", points: [...g().lead, [g().end, 0]] },
                  ]}
                  rules={[{ class: "level", y: 0 }]}
                  label="Gold between the teams"
                >
                  <defs>
                    <linearGradient id={paint} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="0" y2={BOX.height}>
                      <stop class="ally" offset={level()} />
                      <stop class="enemy" offset={level()} />
                    </linearGradient>
                  </defs>
                </LineChart>
                <For each={pins(g())}>
                  {(pin) => (
                    <span
                      class={["pin", pin.mark.side, { turned: pin.turned, pickable: props.onPick !== undefined }]}
                      style={{ left: across(pin.mark.at), top: down(pin.lead) }}
                      data-weight={Math.abs(pin.change)}
                      data-flag={pin.mark.side === "theirs" ? "below" : "above"}
                      ref={tip(() => card(pin))}
                      {...picks(pin.mark)}
                    >
                      <span class="sr-only">{pin.mark.text}</span>
                      <Show when={pin.turned}>
                        <span class="flag" aria-hidden="true">
                          {pin.mark.label} <b>{moved(pin.change)}</b>
                        </span>
                      </Show>
                    </span>
                  )}
                </For>
                <Show when={read() !== null}>
                  <span class="cursor" style={{ left: across(read() ?? 0) }} aria-hidden="true">
                    <i style={{ top: down(leadAt(g().lead, read() ?? 0)) }} />
                  </span>
                </Show>
                <Peak side="ally" sign={1} />
                <Peak side="enemy" sign={-1} />
              </div>
            </Show>
            {/* With the gold drawn, every mark is a point on its line; without it the marks stand in rows of their own. */}
            <Show when={g().lead.length === 0}>
              <Row label="Your team" marks={g().marks.filter((mark) => mark.side !== "theirs")} />
              <Row label="The enemy" marks={g().marks.filter((mark) => mark.side === "theirs")} />
            </Show>
            <ol class="gold-times" aria-hidden="true">
              <For each={times()}>{(at) => <li style={{ left: across(at) }}>{clock(at)}</li>}</For>
            </ol>
          </figure>
        );
      }}
    </Show>
  );
}
