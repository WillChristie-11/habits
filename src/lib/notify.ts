// The notification planner: what to send today and tomorrow, worded from your own whys and
// left-off lines. Pure (no Expo), so it's unit-tested; NotificationBridge schedules the result.
//
// Rules: at most 5 a day; every message offers rather than orders, and carries a reason (the
// item's why or where you left off) whenever the item has one; wording rotates so the same
// message doesn't come two days running; never misses, streaks or %. A type you ignore 5 times
// in a row drops to every other day until you act on one again.
import type { DayRecord, Habit } from '../types';
import { activitiesOf, doneOn, itemsFor, weeklyGoal, type DoneIndex } from './items';
import { addDays, atTime, diffDays, formatTime, weekDays } from './dates';

export const NOTIF_TYPES = ['morning', 'midday', 'tough', 'timed', 'evening', 'catchup'] as const;
export type NotifType = (typeof NOTIF_TYPES)[number];

export const NOTIF_LABEL: Record<NotifType, string> = {
  morning: 'Morning',
  midday: 'Midday',
  tough: 'Tough item',
  timed: 'Timed items',
  evening: 'Evening wrap-up',
  catchup: 'Activity catch-up',
};

export interface NotifSettings {
  morning: { on: boolean; time: string };
  midday: { on: boolean; time: string };
  tough: { on: boolean; time: string };
  /** 10 minutes before each timed item (each item can also be switched off in its edit sheet). */
  timed: { on: boolean };
  evening: { on: boolean; time: string };
  catchup: { on: boolean; time: string };
  /** "Pause all today": the day it was turned on (lapses at midnight). */
  pausedOn: string | null;
}

export const DEFAULT_NOTIFS: NotifSettings = {
  morning: { on: true, time: '08:30' },
  midday: { on: true, time: '13:00' },
  tough: { on: true, time: '15:30' },
  timed: { on: true },
  evening: { on: true, time: '20:30' },
  catchup: { on: true, time: '21:00' },
  pausedOn: null,
};

/** Most notifications on one day, all types together. */
export const DAILY_MAX = 5;
/** Over budget, these go first (then the latest timed reminders). */
const DROP_ORDER: NotifType[] = ['midday', 'tough', 'morning'];
/** Minutes before a timed item. */
export const TIMED_LEAD = 10;
/** Acting on a notification = opening it, or doing a related item within this many minutes. */
export const ACT_WINDOW_MIN = 30;
/** Ignored this many times in a row → every other day. */
export const IGNORE_LIMIT = 5;
export const CATCHUP_MAX = 4;

export interface PlannedNotif {
  /** Also the notification's identifier: `n-<type>-<date>` (timed: `-<item id>`). */
  id: string;
  type: NotifType;
  date: string;
  at: Date;
  title: string;
  body: string;
  /** The items it's about (to tell whether it was acted on). */
  habitIds: number[];
  /** Buttons: tough → Done; evening → Roll to tomorrow; catch-up → one per activity. */
  category?: string;
  buttons?: { id: string; title: string }[];
}

/** One sent (or scheduled) notification, as kept in notif_log. */
export interface NotifLogRow {
  id: string;
  type: NotifType;
  date: string;
  habit_ids: number[];
  sent_at: string;
  opened_at: string | null;
}

// --- Wording ------------------------------------------------------------------------------------

/** A stable number per day, so wording rotates from one day to the next. */
const dayNumber = (date: string) => diffDays('2026-01-01', date);

/** Pick from a list by day: consecutive days get different entries whenever there are two or more. */
const rotate = <T>(list: T[], date: string, salt = 0): T =>
  list[(((dayNumber(date) + salt) % list.length) + list.length) % list.length];

const quote = (s: string) => `“${s.trim().replace(/[.。]+$/, '')}”`;

/** The reasons an item carries: its why, and (tough items) where you left off. */
export function reasons(h: Habit): ('why' | 'leftOff')[] {
  const out: ('why' | 'leftOff')[] = [];
  if (h.why?.trim()) out.push('why');
  if (h.tough && h.left_off?.trim()) out.push('leftOff');
  return out;
}
const hasReason = (h: Habit) => reasons(h).length > 0;

type Style = 'why' | 'question' | 'leftOff';

/** The styles an item can be worded in: why → why or question; left-off → left-off. */
function styles(h: Habit): Style[] {
  const out: Style[] = [];
  if (h.why?.trim()) out.push('why', 'question');
  if (h.tough && h.left_off?.trim()) out.push('leftOff');
  return out;
}

/** An offer about one item, in the day's style. */
export function offer(h: Habit, date: string, salt = 0): { title: string; body: string } | null {
  const list = styles(h);
  if (!list.length) return null;
  const style = rotate(list, date, salt);
  if (style === 'leftOff')
    return { title: `${h.name}?`, body: `You left off at ${h.left_off!.trim()}. Pick it up from there?` };
  if (style === 'question') return { title: `A bit of ${h.name} now?`, body: `Because: ${quote(h.why!)}.` };
  return { title: `${h.name}?`, body: `You said: ${quote(h.why!)}.` };
}

/** "Garden plan — “Tomatoes by August”" or "Garden plan — you left off at seed order". */
function reasonLine(h: Habit, date: string): string {
  const r = rotate(reasons(h), date);
  return r === 'leftOff' ? `${h.name} — you left off at ${h.left_off!.trim()}` : `${h.name} — ${quote(h.why!)}`;
}

// --- Learning -----------------------------------------------------------------------------------

export interface Cadence {
  mode: 'daily' | 'alternate';
  /** Ignored in a row, most recent first. */
  ignored: number;
}

/** Whether a sent notification was acted on: opened, or a related item done / logged / rolled soon after. */
export function actedOn(row: NotifLogRow, records: DayRecord[]): boolean {
  if (row.opened_at) return true;
  const from = new Date(row.sent_at).getTime();
  const to = from + ACT_WINDOW_MIN * 60_000;
  return records.some((r) => {
    if (!row.habit_ids.includes(r.habit_id)) return false;
    const t = new Date(r.timestamp).getTime();
    return t >= from && t <= to;
  });
}

/** Per type: daily, or every other day after IGNORE_LIMIT ignored in a row (until one is acted on). */
export function cadences(log: NotifLogRow[], records: DayRecord[], now: Date): Record<NotifType, Cadence> {
  const out = {} as Record<NotifType, Cadence>;
  for (const type of NOTIF_TYPES) {
    const sent = log
      .filter((r) => r.type === type && new Date(r.sent_at).getTime() <= now.getTime())
      .sort((a, b) => b.sent_at.localeCompare(a.sent_at));
    let ignored = 0;
    for (const r of sent) {
      if (actedOn(r, records)) break;
      ignored++;
    }
    out[type] = { mode: ignored >= IGNORE_LIMIT ? 'alternate' : 'daily', ignored };
  }
  return out;
}

/** The Reminders page's quiet line for a type, or null when it's daily. */
export function cadenceNote(type: NotifType, c: Cadence): string | null {
  return c.mode === 'alternate' ? `${NOTIF_LABEL[type]}: every other day — you've been skipping it` : null;
}

// --- The plan -----------------------------------------------------------------------------------

export interface PlanInput {
  habits: Habit[];
  records: DayRecord[];
  done: DoneIndex;
  /** Item ids rolled to tomorrow, by date. */
  rolled: Map<string, Set<number>>;
  /** Stars are per day, so only today's are known. */
  starredToday: Set<number>;
  settings: NotifSettings;
  log: NotifLogRow[];
  now: Date;
}

/** Everything to schedule for today (still ahead) and tomorrow. */
export function planNotifications(input: PlanInput): PlannedNotif[] {
  const { now, settings, log, records } = input;
  const today = toDateKey(now);
  const cad = cadences(log, records, now);
  const out: PlannedNotif[] = [];
  for (const date of [today, addDays(today, 1)]) {
    if (date === today && settings.pausedOn === today) continue;
    const day = planDay(input, date).filter((n) => n.at.getTime() > now.getTime());
    // Every other day: skip a type that went out (or is planned) the day before.
    const kept = day.filter((n) => {
      if (cad[n.type].mode === 'daily') return true;
      const yesterday = addDays(date, -1);
      const before =
        log.some((r) => r.type === n.type && r.date === yesterday) ||
        out.some((p) => p.type === n.type && p.date === yesterday);
      return !before;
    });
    out.push(...withinBudget(kept));
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime());
}

function toDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Over DAILY_MAX: drop midday, then tough, then morning, then the latest timed ones. */
export function withinBudget(day: PlannedNotif[]): PlannedNotif[] {
  let list = [...day];
  for (const type of DROP_ORDER) {
    if (list.length <= DAILY_MAX) break;
    list = list.filter((n) => n.type !== type);
  }
  while (list.length > DAILY_MAX) {
    const timed = list.filter((n) => n.type === 'timed').sort((a, b) => b.at.getTime() - a.at.getTime());
    if (!timed.length) break;
    list = list.filter((n) => n !== timed[0]);
  }
  return list;
}

function planDay(input: PlanInput, date: string): PlannedNotif[] {
  const { habits, done, rolled, starredToday, settings, now } = input;
  const isToday = date === toDateKey(now);
  const rolledHere = rolled.get(date) ?? new Set<number>();
  const items = itemsFor(habits, done, date).filter((h) => !rolledHere.has(h.id));
  const open = items.filter((h) => !doneOn(done, h.id, date));
  const starred = isToday ? open.filter((h) => starredToday.has(h.id)) : [];
  const tough = open.filter((h) => h.tough);
  const out: PlannedNotif[] = [];
  const at = (hm: string) => atTime(date, hm);
  const id = (type: NotifType, extra = '') => `n-${type}-${date}${extra}`;

  // 1. Morning: how many, and one item with its reason (a starred one first).
  if (settings.morning.on && open.length) {
    const lead = [starred, tough, open].map((l) => l.filter(hasReason)).find((l) => l.length);
    const pick = lead ? rotate(lead, date) : null;
    const count = `${open.length} ${open.length === 1 ? 'thing' : 'things'}`;
    out.push({
      id: id('morning'),
      type: 'morning',
      date,
      at: at(settings.morning.time),
      title: `Today: ${count}.`,
      body: pick ? `${starred.includes(pick) ? 'Starred: ' : ''}${reasonLine(pick, date)}.` : 'Open the list?',
      habitIds: pick ? [pick.id] : open.map((h) => h.id),
    });
  }

  // 2. Midday: one open starred item, with its reason.
  const midPick = starred.filter(hasReason);
  if (settings.midday.on && midPick.length) {
    const h = rotate(midPick, date);
    const o = offer(h, date, 1)!;
    out.push({ id: id('midday'), type: 'midday', date, at: at(settings.midday.time), ...o, habitIds: [h.id] });
  }

  // 3. Tough item: where you left off (or its why). Done right from the notification.
  const toughPick = tough.filter(hasReason);
  if (settings.tough.on && toughPick.length) {
    const h = rotate(toughPick, date);
    const leftOff = rotate(reasons(h), date, 1) === 'leftOff';
    out.push({
      id: id('tough'),
      type: 'tough',
      date,
      at: at(settings.tough.time),
      title: h.name,
      body: leftOff
        ? `${h.name}: you left off at ${h.left_off!.trim()}. A small bit now?`
        : `${h.name}? You said: ${quote(h.why!)}. A small bit now?`,
      habitIds: [h.id],
      category: 'tough',
      buttons: [{ id: 'done', title: 'Done' }],
    });
  }

  // 4. Timed items: 10 minutes before (unless switched off on the item).
  if (settings.timed.on) {
    for (const h of open) {
      if (!h.scheduled_time || h.meta?.remind === false) continue;
      const when = new Date(at(h.scheduled_time).getTime() - TIMED_LEAD * 60_000);
      const o = offer(h, date, 2);
      out.push({
        id: id('timed', `-${h.id}`),
        type: 'timed',
        date,
        at: when,
        title: `${h.name} at ${formatTime(h.scheduled_time)}?`,
        body: o ? o.body : 'In 10 minutes.',
        habitIds: [h.id],
      });
    }
  }

  // 5. Evening: what's left; roll it all to tomorrow from the notification.
  if (settings.evening.on && open.length) {
    const withReason = open.filter(hasReason);
    const r = withReason.length ? rotate(withReason, date) : null;
    const left = `${open.length} left.`;
    out.push({
      id: id('evening'),
      type: 'evening',
      date,
      at: at(settings.evening.time),
      title: left,
      body: `${r ? `${reasonLine(r, date)}. ` : ''}Do one now, or let them roll to tomorrow?`,
      habitIds: open.map((h) => h.id),
      category: 'evening',
      buttons: [{ id: 'roll', title: 'Roll to tomorrow' }],
    });
  }

  // 6. Activity catch-up: under their weekly goal and not logged today; a button logs each.
  if (settings.catchup.on) {
    const week = weekDays(date).filter((d) => d <= date);
    const under = activitiesOf(habits).filter((a) => {
      const goal = weeklyGoal(a);
      if (!goal || doneOn(done, a.id, date)) return false;
      const recs = week.map((d) => done.get(a.id)?.get(d)).filter(Boolean);
      const have =
        goal.in === 'min'
          ? recs.reduce((n, r) => n + (typeof r!.meta?.amount === 'number' ? (r!.meta.amount as number) : 0), 0)
          : recs.length;
      return have < goal.value;
    });
    const list = under.slice(0, CATCHUP_MAX);
    if (list.length)
      out.push({
        id: id('catchup'),
        type: 'catchup',
        date,
        at: at(settings.catchup.time),
        title: 'Did any of these happen today?',
        body: `${list.map((a) => a.name).join(' · ')}. Hold to log one.`,
        habitIds: list.map((a) => a.id),
        category: `catchup-${list.map((a) => a.id).join('-')}`,
        buttons: list.map((a) => ({ id: `log-${a.id}`, title: a.name })),
      });
  }
  return out;
}

// --- Shortcuts helper -----------------------------------------------------------------------------

/**
 * "Copy my whys for Shortcuts": one line per item with a why ("Piano? So I can play one song all
 * the way through"), then one per activity ("Gym instead?"). An iOS Shortcuts automation picks one at
 * random when a chosen app opens.
 */
export function shortcutLines(habits: Habit[]): string[] {
  const items = habits
    .filter((h) => h.kind === 'item' && h.why?.trim())
    .sort((a, b) => a.order - b.order || a.id - b.id)
    .map((h) => `${h.name}? ${h.why!.trim()}`);
  return [...items, ...activitiesOf(habits).map((a) => `${a.name} instead?`)];
}

export const SHORTCUT_HOW_TO = [
  'Open Shortcuts → Automation → + → App.',
  'Choose the apps you tend to open without thinking, tick “Is Opened”, and “Run Immediately”.',
  'Add “Get Random Item from List” and paste the lines into the list.',
  'Add “Show Notification” with the random item.',
];
