import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import * as db from './db/db';
import type { MigrationReport } from './db/migrate';
import { todayKey } from './lib/dates';
import { indexDone, type DoneIndex } from './lib/items';
import type { DayRecord, Habit, HabitInput, Occurrence } from './types';

export interface Settings {
  /** notification taps already applied (so a replayed response isn't applied twice) */
  handledResponses: string[];
  /** Running timers' end times (ms since epoch) by key, so they survive the app being closed. */
  timers: Record<string, number>;
  /** What the v19 redesign moved (Settings → Your data). */
  migration: MigrationReport | null;
}

const DEFAULT_SETTINGS: Settings = { handledResponses: [], timers: {}, migration: null };

interface Store {
  ready: boolean;
  habits: Habit[];
  records: DayRecord[];
  /** Done records by id and date. */
  done: DoneIndex;
  /** Today's date key; rolls over at midnight. */
  today: string;
  settings: Settings;
  addHabit(input: HabitInput): Promise<void>;
  editHabit(id: number, input: HabitInput): Promise<void>;
  removeHabit(id: number): Promise<void>;
  /** Check an item off today, or take the check back. */
  toggleDone(h: Habit): Promise<void>;
  /** Log an activity for today (minutes: how long, for minute activities), or take the log back. */
  logActivity(h: Habit, minutes?: number | null): Promise<void>;
  unlogActivity(h: Habit): Promise<void>;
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
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [now, setNow] = useState(() => new Date());

  const reload = useCallback(async () => {
    const [h, r, o] = await Promise.all([db.loadHabits(), db.loadRecords(), db.loadOccurrences()]);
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
        (s as Record<string, unknown>)[k] = JSON.parse(raw[k]);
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

  const store = useMemo<Store>(
    () => ({
      ready,
      habits,
      records,
      done,
      today,
      settings,
      now,
      occurrences,
      async addHabit(input) {
        await db.createHabit(input);
        await reload();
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
      async logActivity(h, minutes = null) {
        const amount = h.unit === 'min' ? minutes : null;
        await db.setRecord(h.id, today, 'done', { type: h.name.toLowerCase(), amount, unit: h.unit });
        await reload();
      },
      async unlogActivity(h) {
        await db.clearRecord(h.id, today);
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
    [ready, habits, records, done, today, settings, now, occurrences, reload, loadSettingsFromDb],
  );

  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}
