import type { JSX } from "@solidjs/web";
import { createSignal, For, Show } from "solid-js";
import { Icon } from "./icons";

export interface PickerOption<T> {
  value: T;
  label: string;
  icon?: () => JSX.Element;
}

/**
 * One choice among several, kept out of the way: a button that names what is chosen and opens a
 * grid of buttons to choose from, as the region does in the player search. The first option is
 * the one for everything ("All roles") and takes the grid's whole first row; the rest fill
 * `columns`. Choosing closes it, as do Escape and leaving it.
 */
export function Picker<T>(props: {
  /** What is being chosen, for the grid's name and the button's: "Role". */
  label: string;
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
  const onEscape = (e: KeyboardEvent) => {
    if (e.key === "Escape" && open()) close();
  };
  /** Focus going anywhere outside the picker puts the grid away. */
  const leave = (e: FocusEvent) => root?.contains(e.relatedTarget as Node | null) || setOpen(false);
  const pick = (value: T) => {
    close();
    props.onPick(value);
  };
  return (
    <div class="picker" ref={root}>
      <button
        ref={tag}
        onKeyDown={onEscape}
        onFocusOut={leave}
        type="button"
        class="picker-tag"
        aria-label={`${props.label}: ${current()?.label ?? ""}`}
        aria-expanded={open() ? "true" : "false"}
        onClick={() => setOpen(!open())}
      >
        {current()?.icon?.()}
        {current()?.label}
        <Icon name="down" size={14} />
      </button>
      <Show when={open()}>
        <fieldset
          class="segmented picker-grid"
          aria-label={props.label}
          style={{ "--columns": String(props.columns) }}
          onKeyDown={onEscape}
          onFocusOut={leave}
        >
          <For each={props.options} keyed={(o) => o.label}>
            {(o) => (
              <button
                type="button"
                aria-pressed={o().value === props.value ? "true" : "false"}
                onClick={() => pick(o().value)}
              >
                {o().icon?.()}
                {o().label}
              </button>
            )}
          </For>
        </fieldset>
      </Show>
    </div>
  );
}
