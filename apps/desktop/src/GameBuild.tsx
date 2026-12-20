import { createMemo, Errored, For, Loading } from "solid-js";
import { fetchBuild } from "./api";
import { maxOrder } from "./experiments";
import { whole } from "./format";
import { RuneIcon } from "./GameIcons";
import { hasLanes, MODE_LABEL } from "./modes";
import { Skeleton } from "./States";
import { runeTip } from "./Tooltip";
import { ROLE_LABEL } from "./tier";
import type { GameMode, RankFilter, Role, Rune, WornRunes } from "./types";

/**
 * The build for the champion and position in the running game: the skill max order, and the runes
 * the player wears as the game names them. Until the game says, the build's own page stands in,
 * named as the build's. Read-only, since the game has started; the live screen's items follow the
 * build's path as the overlay does.
 */
export function GameBuild(props: {
  slug: string;
  /** The player's role; null in a mode without roles, whose build is the mode's. */
  position: Role | null;
  rank: RankFilter;
  worn: WornRunes | null;
  mode?: GameMode;
}) {
  const mode = () => props.mode ?? "rift";
  /** The build's role on Summoner's Rift, the middle lane's while the game names none. */
  const role = () => (hasLanes(mode()) ? (props.position ?? "MIDDLE") : null);
  const build = createMemo(() => fetchBuild(props.slug, role(), props.rank, mode()));
  const where = () => {
    const r = role();
    return r ? ROLE_LABEL[r] : MODE_LABEL[mode()];
  };
  const runes = (): WornRunes => props.worn ?? build();
  return (
    <section class="game-build" aria-label="Build">
      <Errored
        fallback={
          <p class="meta">
            {role()
              ? "No build for this champion in this role."
              : `No ${MODE_LABEL[mode()]} build for this champion yet.`}
          </p>
        }
      >
        <Loading fallback={<Skeleton label="Loading build…" rows={2} height={36} />}>
          <header class="build-head">
            <h3>Build</h3>
            <span class="meta">
              {where()} · {whole(build().games)} games
            </span>
          </header>
          <dl class="build-rows">
            <dt>Max</dt>
            <dd class="max-order">{maxOrder(build().skill_order).join(" › ")}</dd>
            <dt>{props.worn ? "Your runes" : "Build runes"}</dt>
            <dd class="rune-row">
              <For each={runes().primary.runes.slice(0, 1)}>
                {(keystone) => (
                  <>
                    <RuneIcon rune={keystone} size={32} decorative />
                    <span class="keystone" ref={runeTip(keystone)}>
                      {keystone.name}
                    </span>
                  </>
                )}
              </For>
              <Runes runes={runes().primary.runes.slice(1)} size={24} />
              <span class="split" />
              <Runes runes={runes().secondary.runes} size={24} />
              <span class="split" />
              <Runes runes={runes().shards} size={18} />
            </dd>
          </dl>
        </Loading>
      </Errored>
    </section>
  );
}

function Runes(props: { runes: Rune[]; size: number }) {
  return (
    <For each={props.runes} keyed={(rune) => rune.id}>
      {(rune) => <RuneIcon rune={rune()} size={props.size} />}
    </For>
  );
}
