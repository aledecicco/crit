import { createDeferred } from "solid-js";
import { fetchCatalog, fetchStats } from "./api";
import { championBySlug } from "./catalog";
import { championSplit, type Damage, LOPSIDED_DAMAGE } from "./comp";
import type { Catalog, Death, StatsSnapshot } from "./types";

/**
 * The type most of the damage of those credited with a death is, when it leans one way: each
 * champion's damage to champions in ranked games this patch, shared out by type and averaged over
 * them. Null when it is mixed, or not on record.
 */
export function leanOf(death: Death, catalog: Catalog, snapshot: StatsSnapshot): Damage | null {
  const splits = (death.by ?? []).flatMap((slug) => {
    const champion = championBySlug(catalog, slug);
    return (champion && championSplit({ champion: champion.id, role: null }, snapshot)) ?? [];
  });
  if (splits.length === 0) return null;
  const share = (kind: Damage) => splits.reduce((sum, s) => sum + s[kind], 0) / splits.length;
  if (share("magic") >= LOPSIDED_DAMAGE) return "magic";
  return share("physical") >= LOPSIDED_DAMAGE ? "physical" : null;
}

/**
 * Reads a death's damage type wherever a death is shown: the patch's numbers and the champions,
 * asked for once, the answer null until they are in or when they cannot be had.
 */
export function useLean(enabled: () => boolean = () => true): (death: Death) => Damage | null {
  const known = createDeferred(
    (): Promise<{ catalog: Catalog; snapshot: StatsSnapshot } | null> | null =>
      enabled()
        ? Promise.all([fetchStats("ALL"), fetchCatalog()])
            .then(([stats, catalog]) => (stats?.snapshot && catalog ? { catalog, snapshot: stats.snapshot } : null))
            .catch(() => null)
        : null,
    { loadingValue: null },
  );
  return (death) => {
    const data = known();
    return data ? leanOf(death, data.catalog, data.snapshot) : null;
  };
}
