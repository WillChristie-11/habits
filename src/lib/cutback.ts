// Pure helpers for the Tempted? screen (cut-back items). Nothing here is a score or a streak.
import type { Habit, Occurrence } from '../types';
import { FEELINGS } from '../types';

/** Cut-back items: only logged on Tempted?, never on Today. */
export const isCutBack = (h: Habit) => h.kind === 'habit' && h.habit_kind === 'cut_back';

/** How many recent rated logs the Tempted? summary looks at. */
export const RECENT = 8;

/**
 * "Last 8 times: mostly Drained / Meh" from the follow-up feelings after a cut-back log.
 * One word when a single feeling is at least 60% of them, else the top two.
 */
export function afterFeelingSummary(occ: Occurrence[]): string | null {
  const rated = occ
    .filter((o) => o.feeling != null)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, RECENT);
  if (rated.length < 2) return null;
  const tally = new Map<number, number>();
  for (const o of rated) tally.set(o.feeling!, (tally.get(o.feeling!) ?? 0) + 1);
  const top = [...tally.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  const words =
    top[0][1] / rated.length >= 0.6 || top.length === 1
      ? FEELINGS[top[0][0] - 1]
      : `${FEELINGS[top[0][0] - 1]} / ${FEELINGS[top[1][0] - 1]}`;
  return `Last ${rated.length} ${rated.length === 1 ? 'time' : 'times'}: mostly ${words}`;
}

/** The 2–3 most recent notes written after a log. */
export function recentNotes(occ: Occurrence[], n = 3): string[] {
  return occ
    .filter((o) => o.note?.trim())
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, n)
    .map((o) => o.note!.trim());
}
