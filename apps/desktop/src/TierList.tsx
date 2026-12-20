import { createMemo, createSignal, For } from "solid-js";
import { RANK_OPTIONS, ROLE_OPTIONS } from "./filters";
import { percent } from "./format";
import { ChampionIcon } from "./GameIcons";
import { Icon, LaneIcon } from "./icons";
import { Picker } from "./Picker";
import { nextSort, type Sort, SortHeader } from "./sort";
import { ROLE_LABEL, type SortKey, sortRows, type TierRow } from "./tier";
import type { Catalog, RankFilter, Role } from "./types";

interface Props {
  catalog: Catalog;
  rows: TierRow[];
  /** The role shown; null for every role. */
  role: Role | null;
  onRole: (role: Role | null) => void;
  rank: RankFilter;
  onRank: (rank: RankFilter) => void;
  onOpen: (slug: string) => void;
}

/** Every champion in every role, sortable by any number either way. */
export function TierList(props: Props) {
  const [query, setQuery] = createSignal("");
  const [sort, setSort] = createSignal<Sort<SortKey>>({ key: "tier", direction: "descending" });
  const rows = createMemo(() => sortRows(props.rows, { role: props.role, query: query(), sort: sort() }));

  const header = (column: SortKey, label: string) => (
    <SortHeader column={column} sort={sort()} onSort={(c) => setSort(nextSort(sort(), c))}>
      {label}
    </SortHeader>
  );

  return (
    <article class="tier-list">
      <nav class="toolbar" aria-label="Filters">
        <Picker
          label="Role"
          caption="Role"
          value={props.role}
          options={ROLE_OPTIONS}
          onPick={props.onRole}
          columns={5}
        />
        <Picker
          label="Rank"
          caption="Rank"
          value={props.rank}
          options={RANK_OPTIONS}
          onPick={props.onRank}
          columns={5}
        />
        <input
          type="search"
          aria-label="Find a champion"
          placeholder="Find a champion"
          value={query()}
          onInput={(e) => setQuery(e.currentTarget.value)}
        />
      </nav>
      <table>
        <thead>
          <tr>
            <th class="num">#</th>
            {header("tier", "Tier")}
            <th>Champion</th>
            {header("winRate", "Win rate")}
            {header("pickRate", "Pick")}
            {header("banRate", "Ban")}
          </tr>
        </thead>
        <tbody>
          <For each={rows()} keyed={(row) => `${row.champion.id}:${row.role}`}>
            {(row, i) => (
              <tr>
                <td class="num place">{i() + 1}</td>
                <td class="tier-cell">
                  <span class={["tier", row().tier ? `tier-${row().tier}` : "unsure"]}>{row().tier ?? "–"}</span>
                </td>
                <td>
                  <div class="name-plate">
                    <ChampionIcon catalog={props.catalog} slug={row().champion.slug} size={40} decorative />
                    <button type="button" class="name" onClick={() => props.onOpen(row().champion.slug)}>
                      {row().champion.name}
                    </button>
                    <span class="role">
                      <LaneIcon lane={row().role} size={14} />
                      {ROLE_LABEL[row().role]}
                    </span>
                  </div>
                </td>
                <td class={["num", "rate", { good: row().winLow >= 0.5, bad: row().winHigh < 0.5, dim: !row().tier }]}>
                  {percent(row().winRate)}
                </td>
                <td class="num">{percent(row().pickRate)}</td>
                <td class="num">{percent(row().banRate)}</td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </article>
  );
}
