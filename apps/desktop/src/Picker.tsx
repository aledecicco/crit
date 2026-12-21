import type { JSX } from "@solidjs/web";
import { createSignal, For, Show } from "solid-js";
import { Icon } from "./icons";

export interface PickerOption<T> {
  value: T;
  label: string;
  /** What the button says for it beside the caption, where the label would repeat it: "All". */
  short?: string;
  /** Its mark at a size in pixels: small on the button, large on its tile. */
  icon?: (size: number) => JSX.Element;
}

/**
 * One choice among several, kept out of the way: a button that says what is chosen and opens a
 * panel of tiles to choose from. The first option is the one for everything ("All roles") and lies
 * across the panel's top; the rest are tiles in `columns`. The panel opens on the chosen tile, the
 * arrow keys move between tiles, choosing closes it, as do Escape and leaving it. It opens toward
 * the left when it would run off the window's right edge.
 */
export function Picker<T>(props: {
  /** What is being chosen, for the panel's name and the button's: "Role". */
  label: string;
  /** The same on the button's face, when nothing beside the picker says it. */
  caption?: string;
  value: T;
  options: PickerOption<T>[];
  onPick: (value: T) => void;
  columns: number;
}) {
  const [open, setOpen] = createSignal(false);
  const current = () => props.options.find((o) => o.value === props.value);
  let root: HTMLDivElement | undefined;
  let tag: HTMLButtonElement | undefined;
  const close = () => {
    setOpen(false);
    tag?.focus();
  };
  /** Focus going anywhere outside the picker puts the panel away. */
  const leave = (e: FocusEvent) => root?.contains(e.relatedTarget as Node | null) || setOpen(false);
  const pick = (value: T) => {
    close();
    props.onPick(value);
  };
  /** The tile the arrow key leads to from tile `from`: the option for everything is a row of its own. */
  const toward = (key: string, from: number) => {
    const last = props.options.length - 1;
    if (key === "ArrowRight") return Math.min(from + 1, last);
    if (key === "ArrowLeft") return Math.max(from - 1, 0);
    if (key === "ArrowDown") return from === 0 ? Math.min(1, last) : Math.min(from + props.columns, last);
    if (key === "ArrowUp") return from <= props.columns ? 0 : from - props.columns;
    if (key === "Home") return 0;
    if (key === "End") return last;
    return null;
  };
  const onKey = (e: KeyboardEvent) => {
    if (!open()) return;
    if (e.key === "Escape") return close();
    const tiles = [...(root?.querySelectorAll<HTMLButtonElement>(".pick-panel > button") ?? [])];
    const from = tiles.indexOf(document.activeElement as HTMLButtonElement);
    // From the button itself, any of these keys goes into the panel, on the chosen tile.
    const next = from < 0 ? tiles.findIndex((t) => t.getAttribute("aria-pressed") === "true") : toward(e.key, from);
    if (next === null || toward(e.key, 0) === null) return;
    e.preventDefault();
    tiles[next]?.focus();
  };
  /** Opened: the chosen tile takes the focus, and the panel turns left if the window ends first. */
  const settle = (panel: HTMLElement) =>
    requestAnimationFrame(() => {
      if (!panel.isConnected) return;
      panel.classList.toggle("end", panel.getBoundingClientRect().right > window.innerWidth - 8);
      panel.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
    });

  return (
    <div class="pick" ref={root}>
      <button
        ref={tag}
        type="button"
        class="pick-tag"
        aria-label={`${props.label}: ${current()?.label ?? ""}`}
        aria-expanded={open() ? "true" : "false"}
        onClick={() => setOpen(!open())}
        onKeyDown={onKey}
        onFocusOut={leave}
      >
        <Show when={props.caption}>
          <span class="pick-caption">{props.caption}</span>
        </Show>
        <span class="pick-value">
          {current()?.icon?.(16)}
          {(props.caption && current()?.short) || current()?.label}
          <Icon name="down" size={14} />
        </span>
      </button>
      <Show when={open()}>
        <fieldset
          ref={settle}
          class="pick-panel"
          aria-label={props.label}
          style={{ "--columns": String(props.columns) }}
          onKeyDown={onKey}
          onFocusOut={leave}
        >
          <For each={props.options} keyed={(o) => o.label}>
            {(o) => (
              <button
                type="button"
                aria-pressed={o().value === props.value ? "true" : "false"}
                onClick={() => pick(o().value)}
              >
                {o().icon?.(26)}
                {o().label}
              </button>
            )}
          </For>
        </fieldset>
      </Show>
    </div>
  );
}
