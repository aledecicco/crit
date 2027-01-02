import { For, Show } from "solid-js";
import { wholePercent } from "./format";
import { Icon } from "./icons";
import { type Form, type SessionForm, WORSE_FORMS } from "./tilt";

/** The form as a word, named for its cause. */
const FORM_TEXT: Record<Form, string> = {
  fresh: "Fresh",
  cold: "Cold",
  warm: "Warmed up",
  sharp: "Sharp",
  steady: "Steady",
  tilted: "Tilted",
  tired: "Tired",
  off: "Off",
};

/**
 * How the player's session stands before the next game: the form as a lower third with which game
 * the next one is beside it, then each reason from the player's own record as a lower third of its
 * own: the situation and their win rate in it, with their rate otherwise beside it.
 */
export function FormRead(props: { form: SessionForm }) {
  return (
    <>
      <div class={["session", props.form.form]}>
        <span class="third">
          <b>
            <Show when={WORSE_FORMS.includes(props.form.form)}>
              <Icon name="alert" size={16} />
            </Show>
            Form
          </b>
          <span class="form">{FORM_TEXT[props.form.form]}</span>
        </span>
        <span class="session-game">Game {props.form.played + 1} this session</span>
      </div>
      <Show when={props.form.reasons.length > 0}>
        <ul class="form-reasons">
          <For each={props.form.reasons}>
            {(reason) => (
              <li class={reason.more ? "more" : "less"}>
                <span class="third">
                  <span>{reason.label}</span>
                  <span class="rate">{wholePercent(reason.rate)}</span>
                </span>
                <span class="session-game">
                  {wholePercent(reason.other)} {reason.against}
                </span>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </>
  );
}
