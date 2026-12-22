import { For, Show } from "solid-js";
import { ChampionCards } from "./ChampionCards";
import { championName } from "./catalog";
import { curves, typicalClick } from "./curves";
import { ChampionIcon } from "./GameIcons";
import { poolDoctor } from "./pool";
import { ROLE_LABEL } from "./tier";
import type { Catalog, GameRecord, StatsSnapshot } from "./types";

/**
 * Learning curves for each champion the player has played, then what their games and this patch say
 * of their main role's pool, with a champion that fits it. The pool is left out with nothing to say.
 */
export function YourChampions(props: {
  games: GameRecord[];
  catalog: Catalog;
  snapshot: StatsSnapshot;
  /** Whether the stats server answers; without it the snapshot is made up and the doctor reads games alone. */
  online?: boolean;
  onOpen?: (slug: string) => void;
}) {
  const all = () => curves(props.games);
  const name = (slug: string) => championName(props.catalog, slug);
  const snapshot = () => (props.online ? props.snapshot : { ...props.snapshot, rows: [], bans: [], total_matches: 0 });
  const advice = () => {
    const a = poolDoctor(props.games, props.catalog, snapshot());
    return a && (a.notes.length > 0 || a.suggestion) ? a : null;
  };
  return (
    <section class="your-champions" aria-label="Your champions">
      <h3>Your champions</h3>
      <Show when={typicalClick(all())}>{(at) => <p>A new champion usually clicks for you around game {at()}.</p>}</Show>
      <ChampionCards games={props.games} catalog={props.catalog} onOpen={props.onOpen} />
      <Show when={advice()}>
        {(a) => (
          <div class="pool-doctor">
            <h4>Your {ROLE_LABEL[a().role]} pool</h4>
            <ul>
              <For each={a().notes}>{(n) => <li>{n}</li>}</For>
              <Show when={a().suggestion}>
                {(s) => (
                  <li class="suggestion">
                    <ChampionIcon catalog={props.catalog} slug={s().slug} size={40} decorative />
                    <span>
                      <strong>{name(s().slug)}</strong>
                      {s().reason}
                    </span>
                  </li>
                )}
              </Show>
            </ul>
          </div>
        )}
      </Show>
    </section>
  );
}
