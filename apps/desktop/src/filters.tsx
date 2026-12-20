import { LaneIcon } from "./icons";
import type { PickerOption } from "./Picker";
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

/** The ranks from Iron up, in the ladder's order. */
const LADDER = RANKS.filter((rank) => rank !== "ALL");

/**
 * A rank's place on the ladder, as a mark: a stair of one step a rank, lit up to this one. Ranks
 * are an order, and no colour of Crit's says so: Iron lights one step, Challenger all of them.
 */
function RankSteps(props: { rank: number; size: number }) {
  const steps = LADDER.length;
  return (
    <svg
      class="icon rank-steps"
      viewBox={`0 0 ${steps * 4 - 1} 22`}
      width={(props.size * (steps * 4 - 1)) / 22}
      height={props.size}
      fill="currentColor"
      aria-hidden="true"
    >
      {LADDER.map((_, i) => (
        <rect x={i * 4} y={22 - (4 + i * 2)} width="3" height={4 + i * 2} opacity={i < props.rank ? 1 : 0.22} />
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
        icon: (size: number) => <RankSteps rank={LADDER.indexOf(rank) + 1} size={size * 0.75} />,
      },
);
