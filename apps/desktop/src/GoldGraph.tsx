import { createMemo, createUniqueId, For, Show } from "solid-js";
import { plot } from "./chart";
import { clock } from "./format";
import { goldGraph, leadText, type Mark, pins } from "./gold";
import { Icon } from "./icons";
import { LineChart } from "./LineChart";
import type { Swing } from "./story";
import { tip } from "./Tooltip";
import type { PlayerTimeline } from "./types";

const BOX = { width: 600, height: 220 };
/** Room over the highest point and under the lowest, where each is written. */
const PAD = 34;
/** Minutes between the times written under the chart. */
const EVERY = 5;
/** Gold a lead reaches before its most is written beside the chart. */
const WRITTEN = 500;

/** 4,230 as 4.2K. */
const thousands = (gold: number) => `${(Math.abs(gold) / 1000).toFixed(1)}K`;
/** A change in the gold as the player's team saw it: +1.6K, −0.9K. */
const moved = (gold: number) => `${gold < 0 ? "−" : "+"}${thousands(gold)}`;

/**
 * The gold between the teams over one game, minute by minute: above the level line the player's
 * team led, below it the enemy. Every fight, objective, steal, soul and multikill is a point on the
 * line where it happened, and the few the gold moved most around are written there with how far it
 * moved. The turning points are shaded, the pointer reads a minute, and under the line each team
 * has a row of what it did, each said on hover.
 * A game known only from what it showed as it was played has the rows alone, over its length.
 * Nothing for a game with neither.
 */
export function GoldGraph(props: { timeline: PlayerTimeline; swings: Swing[] }) {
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
        const share = (seconds: number) => Math.min(seconds, g().end) / g().end;
        const times = () =>
          Array.from({ length: Math.floor(g().end / 60 / EVERY) }, (_, i) => (i + 1) * EVERY * 60).filter(
            (at) => g().end - at >= 60,
          );
        const Row = (row: { label: string; marks: Mark[] }) => (
          <Show when={row.marks.length > 0}>
            <ul class="gold-marks" aria-label={row.label}>
              <For each={row.marks}>
                {(mark) => (
                  <li class={mark.side} style={{ left: across(mark.at) }} ref={tip(() => mark.text)}>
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
              </figcaption>
              <div class="gold-plot">
                <For each={props.swings}>
                  {(swing) => (
                    <span
                      class="turn"
                      style={{ left: across(swing.from * 60), right: `calc(100% - ${across(swing.to * 60)})` }}
                    />
                  )}
                </For>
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
                  says={(i) => `${clock(g().lead[i]?.[0] ?? 0)} · ${leadText(g().lead[i]?.[1] ?? 0)}`}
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
                      class={["pin", pin.mark.side, { turned: pin.turned }]}
                      style={{ left: across(pin.mark.at), top: down(pin.lead) }}
                      ref={tip(() => pin.mark.text)}
                    >
                      <Show when={pin.turned}>
                        <span class={["flag", { left: share(pin.mark.at) < 0.16, right: share(pin.mark.at) > 0.84 }]}>
                          {pin.mark.label} <b>{moved(pin.change)}</b>
                        </span>
                      </Show>
                    </span>
                  )}
                </For>
                <Peak side="ally" sign={1} />
                <Peak side="enemy" sign={-1} />
              </div>
            </Show>
            <Row label="Your team" marks={g().marks.filter((mark) => mark.side !== "theirs")} />
            <Row label="The enemy" marks={g().marks.filter((mark) => mark.side === "theirs")} />
            <ol class="gold-times" aria-hidden="true">
              <For each={times()}>{(at) => <li style={{ left: across(at) }}>{clock(at)}</li>}</For>
            </ol>
          </figure>
        );
      }}
    </Show>
  );
}
