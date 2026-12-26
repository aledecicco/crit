import type { GameLine } from "./gameline";
import { LATE_UNTIL_HOUR } from "./tilt";

/** One day of play in a list of games. */
export interface Day {
  /** "Today", "Yesterday", "Sat, Dec 19", and the year for a day of another one. */
  label: string;
  /** Remakes and games whose end was not seen count for neither side. */
  wins: number;
  losses: number;
}

/**
 * The day a game was played on, as local midnight in milliseconds. A day of play runs until the
 * late night ends, so a game begun after midnight belongs with the evening before it.
 */
export function dayOf(startedAt: number) {
  const d = new Date(startedAt);
  d.setHours(d.getHours() - LATE_UNTIL_HOUR);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** A day of play in words: "Today", "Yesterday", "Sat, Dec 19", and the year for a day of another one. */
export function dayLabel(day: number, now: number) {
  const today = dayOf(now);
  // Rounded, since a day the clocks change on is an hour short or long.
  const back = Math.round((today - day) / 86_400_000);
  if (back === 0) return "Today";
  if (back === 1) return "Yesterday";
  const sameYear = new Date(day).getFullYear() === new Date(today).getFullYear();
  return new Date(day).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: sameYear ? undefined : "numeric",
  });
}

/**
 * The days a list of games spans, each on the first of its games in the list, so a list in any
 * order of time reads day by day.
 */
export function days(lines: GameLine[], now: number): Map<GameLine, Day> {
  const heads = new Map<GameLine, Day>();
  let day: number | null = null;
  let tally: Day | null = null;
  for (const l of lines) {
    const played = dayOf(l.endedAt - l.seconds * 1000);
    if (!tally || played !== day) {
      day = played;
      tally = { label: dayLabel(played, now), wins: 0, losses: 0 };
      heads.set(l, tally);
    }
    if (l.remake || l.won === null) continue;
    if (l.won) tally.wins += 1;
    else tally.losses += 1;
  }
  return heads;
}
