// Pure logic for the item list on Today. No %, streaks or "missed": an item is done today or not.
import { TINTS, type DayRecord, type Habit, type HabitInput, type Repeat, type TintName } from '../types';

import { addDays, formatTime, toKey, weekday, weekStart } from './dates';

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

/**
 * Items rolled to tomorrow, by date (from the evening notification): a "skipped" record. They
 * leave that day's list and come back the next day.
 */
export function indexRolled(records: DayRecord[]): Map<string, Set<number>> {
  const out = new Map<string, Set<number>>();
  for (const r of records) {
    if (r.status !== 'skipped') continue;
    if (!out.has(r.date)) out.set(r.date, new Set());
    out.get(r.date)!.add(r.habit_id);
  }
  return out;
}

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

/** The day's items, in the saved (drag) order. */
export function itemsFor(habits: Habit[], idx: DoneIndex, date: string): Habit[] {
  return habits.filter((h) => showsOn(h, idx, date)).sort(byOrder);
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

/**
 * The full schedule, for the edit sheet: "Every day · 3:00 PM", "Mon–Fri", "Mon · Wed · Fri",
 * "Once · 9:30 AM". Runs of three or more days in a row (Monday first) collapse to "Mon–Fri".
 */
export function scheduleLabel(h: Pick<Habit, 'repeat' | 'frequency' | 'scheduled_time'>): string {
  let when = 'Every day';
  if (h.repeat === 'once') when = 'Once';
  else if (h.repeat === 'days') {
    const order = [1, 2, 3, 4, 5, 6, 0];
    const picked = order.filter((d) => (h.frequency.days ?? []).includes(d));
    if (!picked.length) when = 'Some days';
    else if (picked.length < 7) {
      const parts: string[] = [];
      for (let i = 0; i < picked.length; ) {
        let j = i;
        while (j + 1 < picked.length && order.indexOf(picked[j + 1]) === order.indexOf(picked[j]) + 1) j++;
        const run = j - i + 1;
        if (run >= 3) parts.push(`${WEEKDAY_NAMES[picked[i]]}–${WEEKDAY_NAMES[picked[j]]}`);
        else for (let k = i; k <= j; k++) parts.push(WEEKDAY_NAMES[picked[k]]);
        i = j + 1;
      }
      when = parts.join(' · ');
    }
  }
  return h.scheduled_time ? `${when} · ${formatTime(h.scheduled_time)}` : when;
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

// --- Times -----------------------------------------------------------------------------------

const toMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));

/** "40 min", "1 h", "1 h 20 min". */
export function spanLabel(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** "45 min", "2 h", "1 h 30" (the Weeks totals). */
export function totalLabel(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m}` : `${h} h`;
}

/** How long before an item's time it counts as "soon" (and floats to the top). */
export const SOON_MIN = 60;

export interface TimeState {
  kind: 'soon' | 'past' | 'later';
  label: string;
}

/** An item's time line for now: "3:00 PM · in 40 min", "2:00 PM · 20 min ago", or "9:30 PM". */
export function timeState(time: string | null, nowMin: number): TimeState | null {
  if (!time) return null;
  const diff = toMin(time) - nowMin;
  const at = formatTime(time);
  if (diff < 0) return { kind: 'past', label: `${at} · ${spanLabel(-diff)} ago` };
  if (diff <= SOON_MIN) return { kind: 'soon', label: diff === 0 ? `${at} · now` : `${at} · in ${spanLabel(diff)}` };
  return { kind: 'later', label: at };
}

// --- Today ----------------------------------------------------------------------------------

export interface DoneEntry {
  habit: Habit;
  /** when it was checked off or logged (ISO) */
  at: string;
  /** minutes logged, for minute activities */
  minutes: number | null;
}

export interface TodayLayout {
  /** Starred items not done yet (tiles). */
  starred: Habit[];
  /** Everything else not done yet: due within the hour first (by time), then the saved order. */
  list: Habit[];
  /** Items done and activities logged today, earliest first. */
  done: DoneEntry[];
  /** "x of y done" counts items only (activities are never expected). */
  doneCount: number;
  total: number;
}

export function todayLayout(
  habits: Habit[],
  idx: DoneIndex,
  starred: Set<number>,
  date: string,
  nowMin: number,
  /** Ids rolled to tomorrow from this day. */
  rolled: Set<number> = new Set(),
): TodayLayout {
  const items = itemsFor(habits, idx, date).filter((h) => !rolled.has(h.id));
  const open = items.filter((h) => !doneOn(idx, h.id, date));
  const rest = open.filter((h) => !starred.has(h.id));
  const soon = rest
    .filter((h) => timeState(h.scheduled_time, nowMin)?.kind === 'soon')
    .sort((a, b) => (a.scheduled_time ?? '').localeCompare(b.scheduled_time ?? ''));
  const done: DoneEntry[] = [];
  for (const h of [...items, ...activitiesOf(habits)]) {
    const r = idx.get(h.id)?.get(date);
    if (!r) continue;
    const amount = r.meta?.amount;
    done.push({ habit: h, at: r.timestamp, minutes: typeof amount === 'number' ? amount : null });
  }
  done.sort((a, b) => a.at.localeCompare(b.at));
  return {
    starred: open.filter((h) => starred.has(h.id)),
    list: [...soon, ...rest.filter((h) => !soon.includes(h))],
    done,
    doneCount: items.length - open.length,
    total: items.length,
  };
}

/** "Meditate, Walk, Run +1" */
export function doneSummary(done: DoneEntry[], show = 3): string {
  const names = done.map((d) => d.habit.name);
  return names.slice(0, show).join(', ') + (names.length > show ? ` +${names.length - show}` : '');
}

/** Default tints for the usual activities, by name. */
const NAMED_TINTS: Record<string, TintName> = {
  gym: 'sage',
  french: 'lavender',
  read: 'clay',
  reading: 'clay',
  run: 'slate',
  running: 'slate',
};

const isTint = (v: unknown): v is TintName => typeof v === 'string' && (TINTS as readonly string[]).includes(v);

/** An activity's tint: the one chosen (meta.tint), else its name's default, else by its place in the list. */
export function activityTint(h: Pick<Habit, 'id' | 'name' | 'meta'>, activities: Habit[]): TintName {
  if (isTint(h.meta?.tint)) return h.meta.tint;
  const named = NAMED_TINTS[h.name.trim().toLowerCase()];
  if (named) return named;
  if (typeof h.meta?.color === 'number') return TINTS[h.meta.color % TINTS.length];
  return TINTS[
    Math.max(
      0,
      activities.findIndex((a) => a.id === h.id),
    ) % TINTS.length
  ];
}

/** For a new activity: the first tint nobody uses yet (else round again). */
export function nextTint(activities: Habit[]): TintName {
  const used = new Set(activities.map((a) => activityTint(a, activities)));
  return TINTS.find((t) => !used.has(t)) ?? TINTS[activities.length % TINTS.length];
}

/**
 * An activity's weekly goal, in its unit: target_max, counted in meta.goalIn ("times" or "min").
 * Goals from before the redesign have no goalIn and were always a count of days.
 */
export function weeklyGoal(h: Pick<Habit, 'target_max' | 'meta'>): { value: number; in: 'times' | 'min' } | null {
  if (!h.target_max || h.target_max <= 0) return null;
  return { value: h.target_max, in: h.meta?.goalIn === 'min' ? 'min' : 'times' };
}

// --- Weeks ------------------------------------------------------------------------------------

export interface Star {
  habit_id: number;
  date: string;
}

export interface WeekRow {
  habit: Habit;
  /** Monday … Sunday: logged that day */
  days: boolean[];
  count: number;
  minutes: number;
  /** "3× · 70 min", "3×", or with a weekly goal "3/4" / "70/120 min" */
  total: string;
}

/** The right-hand total of a Weeks row. */
export function rowTotal(h: Habit, count: number, minutes: number): string {
  const goal = weeklyGoal(h);
  if (goal?.in === 'min') return `${minutes}/${goal.value} min`;
  if (goal) return `${count}/${goal.value}`;
  if (!count) return '';
  return minutes ? `${count}× · ${totalLabel(minutes)}` : `${count}×`;
}

export interface WeekSummary {
  start: string;
  end: string;
  rows: WeekRow[];
  /** Starred items done on the day they were starred, up to today. */
  starred: { done: number; total: number };
}

export function weekSummary(habits: Habit[], idx: DoneIndex, stars: Star[], start: string, today: string): WeekSummary {
  const end = addDays(start, 6);
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const rows: WeekRow[] = [];
  for (const h of activitiesOf(habits)) {
    if (toKey(new Date(h.created_at)) > end) continue; // didn't exist yet
    const recs = days.map((d) => idx.get(h.id)?.get(d));
    const minutes = recs.reduce((n, r) => n + (typeof r?.meta?.amount === 'number' ? r.meta.amount : 0), 0);
    const count = recs.filter(Boolean).length;
    rows.push({ habit: h, days: recs.map((r) => !!r), count, minutes, total: rowTotal(h, count, minutes) });
  }
  const last = end < today ? end : today;
  const inWeek = stars.filter((s) => s.date >= start && s.date <= last && habits.some((h) => h.id === s.habit_id));
  return {
    start,
    end,
    rows,
    starred: { done: inWeek.filter((s) => doneOn(idx, s.habit_id, s.date)).length, total: inWeek.length },
  };
}

/** Week starts (Mondays), newest first: `count` weeks from `today`'s week back. */
export function weekStarts(today: string, count: number): string[] {
  const out: string[] = [];
  let w = weekStart(today);
  for (let i = 0; i < count; i++, w = addDays(w, -7)) out.push(w);
  return out;
}

/** The week of the oldest item, log or star: Weeks scrolls back to here and stops. */
export function firstWeek(habits: Habit[], records: DayRecord[], stars: Star[]): string | null {
  let first: string | null = null;
  const see = (d: string) => (first = first == null || d < first ? d : first);
  for (const h of habits) if (h.kind === 'item' || h.kind === 'activity') see(toKey(new Date(h.created_at)));
  for (const r of records) see(r.date);
  for (const x of stars) see(x.date);
  return first ? weekStart(first) : null;
}
