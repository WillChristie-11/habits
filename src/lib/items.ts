// Pure logic for the item list on Today. No %, streaks or "missed": an item is done today or not.
import type { DayRecord, Habit, HabitInput, Repeat } from '../types';
import { weekday } from './dates';

export const isItem = (h: Habit) => h.kind === 'item';
export const isActivity = (h: Habit) => h.kind === 'activity';

/** Done records by item id, then date. */
export type DoneIndex = Map<number, Map<string, DayRecord>>;

export function indexDone(records: DayRecord[]): DoneIndex {
  const idx: DoneIndex = new Map();
  for (const r of records) {
    if (r.status !== 'done') continue;
    if (!idx.has(r.habit_id)) idx.set(r.habit_id, new Map());
    idx.get(r.habit_id)!.set(r.date, r);
  }
  return idx;
}

export const doneOn = (idx: DoneIndex, id: number, date: string) => idx.get(id)?.has(date) ?? false;

/** Weekdays (0 = Sunday) an item set to "some days" repeats on. */
export const itemDays = (h: Habit) => (h.repeat === 'days' ? (h.frequency.days ?? []) : null);

/** Whether an item belongs on the given day's list. */
export function showsOn(h: Habit, idx: DoneIndex, date: string): boolean {
  if (!isItem(h)) return false;
  if (h.repeat === 'once') {
    // Open: every day until it's done. Done: only on the day it was done.
    const done = idx.get(h.id);
    return !done || done.size === 0 || done.has(date);
  }
  if (h.repeat === 'days') return (h.frequency.days ?? []).includes(weekday(date));
  return true; // daily (and any row without a repeat yet)
}

const byOrder = (a: Habit, b: Habit) => a.order - b.order || a.id - b.id;

/** The day's items: repeating ones first, then one-offs; each group in its saved order. */
export function itemsFor(habits: Habit[], idx: DoneIndex, date: string): Habit[] {
  const shown = habits.filter((h) => showsOn(h, idx, date)).sort(byOrder);
  return [...shown.filter((h) => h.repeat !== 'once'), ...shown.filter((h) => h.repeat === 'once')];
}

export const activitiesOf = (habits: Habit[]) => habits.filter(isActivity).sort(byOrder);

export const REPEAT_LABEL: Record<Repeat, string> = { daily: 'Every day', days: 'Some days', once: 'Once' };

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "Mon · Wed · Fri" (Monday first), or null for items that aren't on some days. */
export function daysLabel(h: Habit): string | null {
  const days = itemDays(h);
  if (!days?.length) return null;
  return [1, 2, 3, 4, 5, 6, 0]
    .filter((d) => days.includes(d))
    .map((d) => WEEKDAY_NAMES[d])
    .join(' · ');
}

/** A blank row of the given kind, with every kept column at its default. */
export function blankInput(kind: 'item' | 'activity' | 'cut_back'): HabitInput {
  return {
    kind: kind === 'cut_back' ? 'habit' : kind,
    name: '',
    repeat: kind === 'item' ? 'daily' : null,
    tough: false,
    left_off: null,
    why: null,
    frequency: { type: 'daily' },
    habit_kind: kind === 'cut_back' ? 'cut_back' : 'want',
    unit: kind === 'activity' ? 'times' : null,
    check_minutes: 45,
    locked: false,
    meta: null,
    minimum_version: null,
    messages: [],
    session_minutes: 15,
    ready_minutes: 3,
    ladder: [],
    ladder_index: 0,
    pair_with: null,
    ask_note: false,
    target_min: null,
    target_max: null,
    plan_when: null,
    plan_action: null,
    obstacle: null,
    stack_after: null,
    scheduled_time: null,
    end_time: null,
    reminder: false,
    remind_before: 0,
  };
}

/** An existing row as form input, every field carried over. */
export function toInput(h: Habit): HabitInput {
  const { id: _id, order: _o, created_at: _c, paused_from: _pf, paused_until: _pu, ...rest } = h;
  return rest;
}
