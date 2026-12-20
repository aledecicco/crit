import { LaneIcon } from "./icons";
import type { PickerOption } from "./Picker";
import { CRESTS } from "./rankCrests";
import { ROLE_LABEL, titleCase } from "./tier";
import { RANKS, type RankFilter, ROLES, type Role } from "./types";

/** The roles to filter by, every role first. */
export const ROLE_OPTIONS: PickerOption<Role | null>[] = [
  { value: null, label: "All roles", short: "All" },
  ...ROLES.map((role) => ({
    value: role,
    label: ROLE_LABEL[role],
    icon: (size: number) => <LaneIcon lane={role} size={size} />,
  })),
];

/** A rank's crest, Riot's own, at `size` pixels tall. */
function RankCrest(props: { rank: Exclude<RankFilter, "ALL">; size: number }) {
  const crest = CRESTS[props.rank];
  const [, , width = 1, height = 1] = crest.box.split(" ").map(Number);
  return (
    <svg class="icon" viewBox={crest.box} width={(props.size * width) / height} height={props.size} aria-hidden="true">
      {crest.paths.map((path) => (
        <path d={path.d} fill={path.fill} fill-rule={path.evenodd ? "evenodd" : undefined} />
      ))}
    </svg>
  );
}

/** The ranks to filter by, every rank first. */
export const RANK_OPTIONS: PickerOption<RankFilter>[] = RANKS.map((rank) =>
  rank === "ALL"
    ? { value: rank, label: "All ranks", short: "All" }
    : {
        value: rank,
        label: titleCase(rank),
        icon: (size: number) => <RankCrest rank={rank} size={size} />,
      },
);
