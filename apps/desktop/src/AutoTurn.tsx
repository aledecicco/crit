import { createSignal, For, onCleanup, Show } from "solid-js";
import { armChampion, fetchArmed, onArmed } from "./api";
import { championById } from "./catalog";
import { ChampionIcon } from "./GameIcons";
import { toastFailure } from "./Toast";
import { tip } from "./Tooltip";
import type { Armed, Catalog, ChampionId, ChampSelect } from "./types";

type Kind = "ban" | "pick";

const LABEL: Record<Kind, string> = { ban: "Auto-ban", pick: "Auto-pick" };
/** The same lock on the player's own turn: one click does it. */
const NOW: Record<Kind, string> = { ban: "Ban", pick: "Lock in" };

/**
 * The ban and the pick the player can arm in this champion select: the champion they show for
 * each, locked in for them once when its turn comes. Each starts off, names its champion, and is
 * off again once used, or once the champion is banned or taken. On the player's own turn it is a
 * plain button instead, which bans or locks in that champion at the click.
 */
export function AutoTurn(props: { select: ChampSelect; catalog: Catalog }) {
  const [armed, setArmed] = createSignal<Armed | null>(null);
  // Listen before reading, so an event that lands first wins over the older answer to the read.
  let heard = false;
  const stop = onArmed((next) => {
    heard = true;
    setArmed(next);
  }).catch(() => () => {});
  fetchArmed().then(
    (now) => heard || setArmed(now),
    () => {},
  );
  onCleanup(() => void stop.then((unlisten) => unlisten()).catch(() => {}));

  const me = () => props.select.allies.find((p) => p.is_me);
  const others = () => [...props.select.allies, ...props.select.enemies].filter((p) => !p.is_me);
  const banned = (id: ChampionId) => [...props.select.ally_bans, ...props.select.enemy_bans].includes(id);
  /** The bans are made once picks are under way. */
  const bansOver = () => others().some((p) => p.acting === "pick" || p.pick === "locked");
  /** The champion each toggle names: the one armed, else the one the player shows, while it can still be locked. */
  const champion = (kind: Kind): ChampionId | null => {
    const mine = me();
    if (!mine) return null;
    const on = armed()?.[kind] ?? null;
    if (on !== null) return on;
    if (kind === "ban") {
      if (props.select.my_ban != null || (bansOver() && mine.acting !== "ban")) return null;
      const shown = mine.banning ?? armed()?.shown_ban ?? null;
      return shown !== null && !banned(shown) && !others().some((p) => p.champion === shown) ? shown : null;
    }
    if (mine.pick === "locked") return null;
    const shown = mine.champion ?? armed()?.shown_pick ?? null;
    const taken = (id: ChampionId) => others().some((p) => p.pick === "locked" && p.champion === id);
    return shown !== null && !banned(shown) && !taken(shown) ? shown : null;
  };
  const rows = () =>
    (["ban", "pick"] as const).flatMap((kind) => {
      const shown = championById(props.catalog, champion(kind));
      const now = props.select.phase === "BAN_PICK" && me()?.acting === kind;
      return shown ? [{ kind, champion: shown, on: armed()?.[kind] === shown.id, now }] : [];
    });
  const label = (row: { kind: Kind; now: boolean }) => (row.now ? NOW : LABEL)[row.kind];
  /** Arming on the player's own turn locks at once, so the plain button arms and never takes off. */
  const act = (row: { kind: Kind; champion: { id: ChampionId }; on: boolean; now: boolean }) =>
    void armChampion(row.kind, row.on && !row.now ? null : row.champion.id).then(setArmed, (e) =>
      toastFailure(
        row.now ? `Could not ${NOW[row.kind].toLowerCase()}.` : `Could not set ${LABEL[row.kind].toLowerCase()}.`,
        e,
      ),
    );

  return (
    <Show when={rows().length > 0}>
      <section class="auto-turn" aria-label="On your turn">
        <For each={rows()} keyed={(row) => row.kind}>
          {(row) => (
            <button
              type="button"
              class={["third auto", { "on-turn": row().now }]}
              aria-label={`${label(row())} ${row().champion.name}`}
              aria-pressed={row().now ? undefined : row().on ? "true" : "false"}
              ref={tip(() => {
                const does = row().kind === "ban" ? `Bans ${row().champion.name}` : `Locks in ${row().champion.name}`;
                return row().now ? does : `${does} when your ${row().kind} comes up`;
              })}
              onClick={() => act(row())}
            >
              <b>{label(row())}</b>
              <span>
                <ChampionIcon catalog={props.catalog} slug={row().champion.slug} size={20} decorative tip={false} />
                {row().champion.name}
              </span>
              <Show when={!row().now}>
                <span>{row().on ? "On" : "Off"}</span>
              </Show>
            </button>
          )}
        </For>
      </section>
    </Show>
  );
}
