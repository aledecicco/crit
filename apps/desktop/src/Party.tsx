import { For, Show } from "solid-js";
import { championArt, profileIcon } from "./api";
import { championById } from "./catalog";
import { plural } from "./format";
import { bestPicks, streakText, wonShare } from "./groups";
import { Icon, LaneIcon } from "./icons";
import { queueLabel } from "./profile";
import { ROLE_LABEL } from "./tier";
import type { Catalog, Party, PartyMember } from "./types";

/** Queues the app has no name for read as this. */
const UNNAMED = queueLabel(-1);

/**
 * The lobby the player is in with others, on the stage over the Play button: a lineup of faces, the
 * player first, each on the art of their best champion in the games played together, with the roles
 * they picked at the top and their name at the foot; under it the lobby's queue and those games'
 * record. A face opens its player; the record opens the groups.
 */
export function PartyLine(props: {
  party: Party;
  catalog: Catalog;
  /** The player's own champion, by slug, for their face before the games together give one. */
  mine?: string;
  onOpenPlayer: (riotId: string) => void;
  onOpenGroups: () => void;
}) {
  const queue = () => queueLabel(props.party.queue_id);
  const picks = () => (props.party.group ? bestPicks(props.party.group) : []);
  /** The champion a face stands on: their best in the games together, or else their most played there. */
  const art = (m: PartyMember) => {
    const i = props.party.members.indexOf(m);
    const id = picks()[i]?.champion ?? props.party.group?.members[i]?.champions[0]?.champion;
    return championById(props.catalog, id)?.slug ?? (m.me ? props.mine : undefined);
  };
  const icon = (m: PartyMember) => profileIcon(props.catalog.version, m.icon);
  return (
    <section class="party" aria-label="Party">
      <ul class="party-faces" style={{ "--players": props.party.members.length }}>
        <For each={props.party.members}>
          {(m) => (
            <li style={{ "--nth": props.party.members.indexOf(m) }}>
              <button
                type="button"
                class="face"
                disabled={!m.riot_id}
                onClick={() => m.riot_id && props.onOpenPlayer(m.riot_id)}
              >
                <Show
                  when={art(m)}
                  fallback={<img class="art" src={icon(m)} alt="" onError={(e) => e.currentTarget.remove()} />}
                >
                  {(slug) => (
                    <img
                      class="art"
                      src={championArt("centered", slug())}
                      alt=""
                      onError={(e) => e.currentTarget.remove()}
                    />
                  )}
                </Show>
                <span class="lanes">
                  <For each={m.roles}>{(r) => <LaneIcon lane={r} size={16} label={ROLE_LABEL[r]} />}</For>
                </span>
                <span class="who">
                  <img src={icon(m)} alt="" width="24" height="24" onError={(e) => e.currentTarget.remove()} />
                  <strong>{m.me ? "You" : m.name || "A player"}</strong>
                </span>
              </button>
            </li>
          )}
        </For>
      </ul>
      <div class="thirds">
        <Show when={queue() !== UNNAMED}>
          <span class="third">
            <b>Lobby</b>
            <span>{queue()}</span>
          </span>
        </Show>
        <Show when={props.party.group}>
          {(g) => (
            <>
              <button type="button" class="third together" onClick={props.onOpenGroups}>
                <b>{g().name ?? "Together"}</b>
                <span>
                  {plural(g().record.games, "game")} · {wonShare(g().record)}% won
                  <Icon name="right" size={16} />
                </span>
              </button>
              <Show when={streakText(g().streak)}>
                {(run) => (
                  <span class={["third", "run", g().streak > 0 ? "good" : "bad"]}>
                    <span>{run()}</span>
                  </span>
                )}
              </Show>
            </>
          )}
        </Show>
      </div>
    </section>
  );
}
