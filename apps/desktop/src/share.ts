/**
 * `after`, keeping every part of `before` that says the same: the client sends its whole state
 * again on each change, and what did not change stays the object it was, so nothing drawn from it
 * is drawn again. The same state through and through is `before` itself.
 */
export function share<T>(before: T, after: T): T {
  if (Object.is(before, after)) return before;
  if (typeof before !== "object" || typeof after !== "object" || before === null || after === null) return after;
  if (Array.isArray(before) !== Array.isArray(after)) return after;
  if (Array.isArray(before) && Array.isArray(after)) {
    let same = before.length === after.length;
    const next = after.map((item, i) => {
      const kept = share(before[i], item);
      if (kept !== before[i]) same = false;
      return kept;
    });
    return same ? before : (next as T);
  }
  const was = before as Record<string, unknown>;
  const now = after as Record<string, unknown>;
  const keys = Object.keys(now);
  let same = keys.length === Object.keys(was).length;
  const next: Record<string, unknown> = {};
  for (const key of keys) {
    next[key] = share(was[key], now[key]);
    if (next[key] !== was[key] || !(key in was)) same = false;
  }
  return same ? before : (next as T);
}
