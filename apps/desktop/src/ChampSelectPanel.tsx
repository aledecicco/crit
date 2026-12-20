import { For, Show } from "solid-js";
import { championById } from "./catalog";
import { ChampionIcon } from "./GameIcons";
import { LaneMark } from "./icons";
import { hasLanes, MODE_LABEL } from "./modes";
import { tip } from "./Tooltip";
import type { Catalog, ChampionId, ChampSelect, ChampSelectPhase, ChampSelectPlayer, PickState } from "./types";

interface Props {
  select: ChampSelect;
  catalog: Catalog;
  /** Opens a champion's page. */
  onOpen: (slug: string) => void;
  /** The game has no bans, whatever its mode: a duel's. */
  noBans?: boolean;
}

const PHASE_LABEL: Record<ChampSelectPhase, string> = {
  PLANNING: "Planning",
  BAN_PICK: "Bans and picks",
  FINALIZATION: "Finalizing",
  GAME_STARTING: "Game starting",
  UNKNOWN: "Champion select",
};

const PICK_LABEL: Record<PickState, string> = {
  none: "",
  intent: "Planned",
  hovering: "Hovering",
  locked: "Locked",
};

export function ChampSelectPanel(props: Props) {
  const champion = (id: ChampionId | null) => championById(props.catalog, id);
  const me = () => props.select.allies.find((p) => p.is_me);
  const mine = () => champion(me()?.champion ?? null);
  // A mode that hides the enemy's champions until the game, as ARAM does, has no enemy team to list.
  const enemySeen = () => hasLanes(props.select.mode) || props.select.enemies.some((p) => p.champion !== null);

  // Locked bans, then the teammates' hovered ones, faded until they lock.
  const Bans = (bansProps: { ids: ChampionId[]; hovered: ChampionId[]; label: string }) => (
    <ul class="bans" aria-label={bansProps.label}>
      <li class="bans-label" aria-hidden="true">
        Bans
      </li>
      <For
        each={[
          ...bansProps.ids.map((id) => ({ id, hovered: false })),
          ...bansProps.hovered.map((id) => ({ id, hovered: true })),
        ]}
        keyed={(ban) => `${ban.id}-${ban.hovered}`}
      >
        {(ban) => (
          <li
            class={{ hovered: ban().hovered }}
            ref={tip(() => `${champion(ban().id)?.name ?? "?"}${ban().hovered ? " (hovered)" : ""}`)}
          >
            <Show when={champion(ban().id)} fallback={<span class="dim">?</span>}>
              {(c) => (
                <button type="button" class="link" onClick={() => props.onOpen(c().slug)}>
                  <ChampionIcon catalog={props.catalog} slug={c().slug} size={24} tip={false} />
                </button>
              )}
            </Show>
          </li>
        )}
      </For>
    </ul>
  );
  /** Only Summoner's Rift drafts ban; a mode without bans shows no empty ban row. */
  const bans = () =>
    (hasLanes(props.select.mode) && !props.noBans) ||
    props.select.ally_bans.length + props.select.enemy_bans.length > 0;
  const hoveredBans = (players: ChampSelectPlayer[]) => players.flatMap((p) => (p.banning ? [p.banning] : []));
  const stateText = (player: ChampSelectPlayer) => {
    if (player.acting === "ban") return player.banning ? `Banning ${champion(player.banning)?.name ?? ""}` : "Banning…";
    if (player.acting === "pick" && player.pick !== "hovering") return "Picking…";
    return PICK_LABEL[player.pick];
  };

  const Team = (teamProps: { players: ChampSelectPlayer[]; label: string }) => (
    <ul class="team" aria-label={teamProps.label}>
      <For each={teamProps.players} keyed={(p) => p.cell_id}>
        {(player) => (
          <li class={{ me: player().is_me, acting: player().acting !== null }}>
            <LaneMark lane={player().position} />
            <Show when={champion(player().champion)} fallback={<span class="slot" />}>
              {(c) => (
                <button type="button" class="link pick" onClick={() => props.onOpen(c().slug)}>
                  <ChampionIcon catalog={props.catalog} slug={c().slug} skin={player().skin} size={32} decorative />
                  {c().name}
                </button>
              )}
            </Show>
            <span class="dim state">
              {stateText(player())}
              {player().is_me ? " · You" : ""}
            </span>
          </li>
        )}
      </For>
    </ul>
  );

  return (
    <section class="champ-select" aria-label="Champion select">
      <header>
        <h2>Champion select</h2>
        <Show when={(hasLanes(props.select.mode) && !props.noBans) || props.select.phase !== "BAN_PICK"}>
          <span class="phase-tag">{PHASE_LABEL[props.select.phase]}</span>
        </Show>
        <Show when={!hasLanes(props.select.mode) && !props.noBans}>
          <span class="phase-tag mode-tag">{MODE_LABEL[props.select.mode]}</span>
        </Show>
        <Show when={props.noBans}>
          <span class="phase-tag mode-tag">Duel</span>
        </Show>
        <Show when={mine()}>
          {(c) => (
            <button type="button" class="open-mine" onClick={() => props.onOpen(c().slug)}>
              {c().name} build
            </button>
          )}
        </Show>
      </header>
      <div class="teams">
        <div>
          <h3>Your team</h3>
          <Show when={bans()}>
            <Bans ids={props.select.ally_bans} hovered={hoveredBans(props.select.allies)} label="Your bans" />
          </Show>
          <Team players={props.select.allies} label="Your team" />
        </div>
        <Show when={enemySeen()}>
          <div>
            <h3>Enemy team</h3>
            <Show when={bans()}>
              <Bans ids={props.select.enemy_bans} hovered={hoveredBans(props.select.enemies)} label="Enemy bans" />
            </Show>
            <Team players={props.select.enemies} label="Enemy team" />
          </div>
        </Show>
      </div>
    </section>
  );
}
