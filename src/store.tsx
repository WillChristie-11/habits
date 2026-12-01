import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import * as db from './db/db';
import type { MigrationReport } from './db/migrate';
import { todayKey } from './lib/dates';
import { indexDone, indexRolled, itemsFor, type DoneIndex, type Star } from './lib/items';
import { DEFAULT_NOTIFS, type NotifLogRow, type NotifSettings, type PlannedNotif } from './lib/notify';
import type { DayRecord, Habit, HabitInput, Occurrence } from './types';

export interface Settings {
  /** notification taps already applied (so a replayed response isn't applied twice) */
  handledResponses: string[];
  /** Running timers' end times (ms since epoch) by key, so they survive the app being closed. */
  timers: Record<string, number>;
  /** What the v19 redesign moved (Settings → Your data). */
  migration: MigrationReport | null;
  /** Each notification type on/off and its time; "Pause all today". */
  notifications: NotifSettings;
  /** Tempted? (cut-back items) is switched off; its data stays. Settings → Show Tempted?. */
  showTempted: boolean;
}

const DEFAULT_SETTINGS: Settings = {
  handledResponses: [],
  timers: {},
  migration: null,
  notifications: DEFAULT_NOTIFS,
  showTempted: false,
};

interface Store {
  ready: boolean;
  habits: Habit[];
  records: DayRecord[];
  /** Done records by id and date. */
  done: DoneIndex;
  /** Today's date key; rolls over at midnight. */
  today: string;
  /** Every star (one per item per day), for the Weeks sheet. */
  stars: Star[];
  /** Ids starred today. */
  starredToday: Set<number>;
  /** Star or unstar an item for today. */
  setStar(id: number, on: boolean): Promise<void>;
  /** Save a new list order (ids in order). */
  reorder(ids: number[]): Promise<void>;
  /** Items rolled to tomorrow, by date. */
  rolled: Map<string, Set<number>>;
  /** Roll today's open items (or the given ones) to tomorrow. */
  rollToTomorrow(ids?: number[]): Promise<void>;
  /** Every notification sent or scheduled (newest last). */
  notifLog: NotifLogRow[];
  /** Write what was just scheduled to the log. */
  syncNotifLog(planned: PlannedNotif[]): Promise<void>;
  /** A notification was tapped or a button used. */
  markNotif(id: string): Promise<void>;
  updateNotifications(patch: Partial<NotifSettings>): Promise<void>;
  /** A tough item's "Left off at…" line. */
  setLeftOff(h: Habit, text: string | null): Promise<void>;
  settings: Settings;
  /** Returns the new id. */
  addHabit(input: HabitInput): Promise<number>;
  editHabit(id: number, input: HabitInput): Promise<void>;
  removeHabit(id: number): Promise<void>;
  /** Check an item off today, or take the check back. */
  toggleDone(h: Habit): Promise<void>;
  /**
   * Log an activity (one log per day). Defaults: today, now. Returns false if that day already
   * has a log.
   */
  logActivity(h: Habit, opts?: { date?: string; at?: Date; minutes?: number | null }): Promise<boolean>;
  /** Set or clear how long a minute activity's log was. */
  setActivityMinutes(h: Habit, date: string, minutes: number | null): Promise<void>;
  unlogActivity(h: Habit, date?: string): Promise<void>;
  /** Cut-back logs, oldest first. */
  occurrences: Occurrence[];
  logOccurrence(h: Habit): Promise<number>;
  rateOccurrence(id: number, patch: { feeling?: number | null; note?: string | null }): Promise<void>;
  removeOccurrence(id: number): Promise<void>;
  /** Live clock, refreshed every 30 s and on returning to the app. */
  now: Date;
  /** Save (or clear, with null) a timer's end time. */
  setTimerEnd(key: string, endsAt: number | null): void;
  updateSettings(patch: Partial<Settings>): Promise<void>;
  /** Re-read everything from the database (after an import). */
  reloadAll(): Promise<void>;
}

const StoreContext = createContext<Store | null>(null);

export function useStore(): Store {
  const s = useContext(StoreContext);
  if (!s) throw new Error('useStore outside StoreProvider');
  return s;
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [habits, setHabits] = useState<Habit[]>([]);
  const [records, setRecords] = useState<DayRecord[]>([]);
  const [occurrences, setOccurrences] = useState<Occurrence[]>([]);
  const [stars, setStars] = useState<Star[]>([]);
  const [notifLog, setNotifLog] = useState<NotifLogRow[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [now, setNow] = useState(() => new Date());

  const reload = useCallback(async () => {
    const [h, r, o, st, nl] = await Promise.all([
      db.loadHabits(),
      db.loadRecords(),
      db.loadOccurrences(),
      db.loadStars(),
      db.loadNotifLog(),
    ]);
    setNotifLog(nl);
    setStars(st);
    setHabits(h);
    setRecords(r);
    setOccurrences(o);
  }, []);

  const loadSettingsFromDb = useCallback(async () => {
    const raw = await db.loadSettings();
    const s = { ...DEFAULT_SETTINGS };
    for (const k of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
      if (raw[k] == null) continue;
      try {
        const v = JSON.parse(raw[k]);
        const d = DEFAULT_SETTINGS[k];
        // Objects merge over their defaults, so settings added later get a value.
        (s as Record<string, unknown>)[k] =
          d && typeof d === 'object' && !Array.isArray(d) && v && typeof v === 'object' ? { ...d, ...v } : v;
      } catch {}
    }
    setSettings(s);
  }, []);

  useEffect(() => {
    (async () => {
      await loadSettingsFromDb();
      await reload();
      setReady(true);
    })();
  }, [reload, loadSettingsFromDb]);

  // Keep "now" fresh so the date rolls over at midnight.
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    const sub = AppState.addEventListener('change', (st) => st === 'active' && setNow(new Date()));
    return () => {
      clearInterval(t);
      sub.remove();
    };
  }, []);

  const today = todayKey(now);
  const done = useMemo(() => indexDone(records), [records]);
  const rolled = useMemo(() => indexRolled(records), [records]);
  const starredToday = useMemo(
    () => new Set(stars.filter((x) => x.date === today).map((x) => x.habit_id)),
    [stars, today],
  );

  const store = useMemo<Store>(
    () => ({
      ready,
      habits,
      records,
      done,
      today,
      stars,
      starredToday,
      settings,
      now,
      occurrences,
      async setStar(id, on) {
        // Optimistic, so a swipe feels instant.
        setStars((cur) =>
          on
            ? [...cur.filter((x) => !(x.habit_id === id && x.date === today)), { habit_id: id, date: today }]
            : cur.filter((x) => !(x.habit_id === id && x.date === today)),
        );
        await db.setStar(id, today, on);
      },
      async reorder(ids) {
        setHabits((prev) => prev.map((h) => (ids.includes(h.id) ? { ...h, order: ids.indexOf(h.id) } : h)));
        await db.reorderHabits(ids);
        await reload();
      },
      rolled,
      async rollToTomorrow(ids) {
        const open =
          ids ??
          itemsFor(habits, done, today)
            .filter((h) => !done.get(h.id)?.has(today))
            .map((h) => h.id);
        await db.rollItems(open, today);
        await reload();
      },
      notifLog,
      async syncNotifLog(planned) {
        await db.syncNotifLog(planned, new Date());
        setNotifLog(await db.loadNotifLog());
      },
      async markNotif(id) {
        await db.markNotifOpened(id);
        setNotifLog(await db.loadNotifLog());
      },
      async updateNotifications(patch) {
        const next = { ...settings.notifications, ...patch };
        setSettings((cur) => ({ ...cur, notifications: next }));
        await db.saveSetting('notifications', JSON.stringify(next));
      },
      async setLeftOff(h, text) {
        await db.setLeftOff(h.id, text?.trim() || null);
        await reload();
      },
      async addHabit(input) {
        const id = await db.createHabit(input);
        await reload();
        return id;
      },
      async editHabit(id, input) {
        await db.updateHabit(id, input);
        await reload();
      },
      async removeHabit(id) {
        await db.deleteHabit(id);
        await reload();
      },
      async toggleDone(h) {
        if (done.get(h.id)?.has(today)) await db.clearRecord(h.id, today);
        else await db.setRecord(h.id, today, 'done');
        await reload();
      },
      async logActivity(h, { date = today, at = new Date(), minutes = null } = {}) {
        if (done.get(h.id)?.has(date)) return false;
        const amount = h.unit === 'min' ? minutes : null;
        await db.setRecord(h.id, date, 'done', { type: h.name.toLowerCase(), amount, unit: h.unit }, at.toISOString());
        await reload();
        return true;
      },
      async setActivityMinutes(h, date, minutes) {
        const r = done.get(h.id)?.get(date);
        if (!r) return;
        await db.setRecordMeta(h.id, date, { ...(r.meta ?? {}), amount: minutes });
        await reload();
      },
      async unlogActivity(h, date = today) {
        await db.clearRecord(h.id, date);
        await reload();
      },
      async logOccurrence(h) {
        const id = await db.addOccurrence(h.id, new Date().toISOString());
        await reload();
        return id;
      },
      async rateOccurrence(id, patch) {
        setOccurrences((list) => list.map((o) => (o.id === id ? { ...o, ...patch } : o)));
        await db.updateOccurrence(id, patch);
      },
      async removeOccurrence(id) {
        await db.deleteOccurrence(id);
        await reload();
      },
      setTimerEnd(key, endsAt) {
        setSettings((cur) => {
          const timers = { ...cur.timers };
          if (endsAt == null) delete timers[key];
          else timers[key] = endsAt;
          // Drop anything that ended more than a day ago.
          for (const k of Object.keys(timers)) if (timers[k] < Date.now() - 86_400_000) delete timers[k];
          db.saveSetting('timers', JSON.stringify(timers));
          return { ...cur, timers };
        });
      },
      async updateSettings(patch) {
        setSettings((s) => ({ ...s, ...patch }));
        await Promise.all(Object.entries(patch).map(([k, v]) => db.saveSetting(k, JSON.stringify(v))));
      },
      async reloadAll() {
        await loadSettingsFromDb();
        await reload();
      },
    }),
    [
      ready,
      habits,
      records,
      done,
      rolled,
      today,
      stars,
      starredToday,
      notifLog,
      settings,
      now,
      occurrences,
      reload,
      loadSettingsFromDb,
    ],
  );

  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}
