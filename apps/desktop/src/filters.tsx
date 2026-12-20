import { LaneIcon } from "./icons";
import type { PickerOption } from "./Picker";
import { ROLE_LABEL, titleCase } from "./tier";
import { RANKS, type RankFilter, ROLES, type Role } from "./types";

/** The roles to filter by, every role first. */
export const ROLE_OPTIONS: PickerOption<Role | null>[] = [
  { value: null, label: "All roles" },
  ...ROLES.map((role) => ({ value: role, label: ROLE_LABEL[role], icon: () => <LaneIcon lane={role} /> })),
];

/** The ranks to filter by, every rank first. */
export const RANK_OPTIONS: PickerOption<RankFilter>[] = RANKS.map((rank) => ({
  value: rank,
  label: rank === "ALL" ? "All ranks" : titleCase(rank),
}));
