// The only code that touches SQLite. The schema and its upgrades live in schema.ts.
import * as SQLite from 'expo-sqlite';
import type { ActivityUnit, DayRecord, Frequency, Habit, HabitInput, Meta, Occurrence, RecordStatus } from '../types';
import { BACKUP_APP, type Backup } from '../lib/backupFormat';
import { SCHEMA_VERSION, upgrade, type SqlDb } from './schema';
import { migrateToItems } from './migrate';
import { NOTIF_TYPES, type NotifLogRow, type NotifType, type PlannedNotif } from '../lib/notify';

export { SCHEMA_VERSION };

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) dbPromise = open();
  return dbPromise;
}

async function open() {
  const db = await SQLite.openDatabaseAsync('habits.db');
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  await upgrade(db as unknown as SqlDb, row?.user_version ?? 0);
  return db;
}

interface HabitRow {
  id: number;
  kind: string;
  name: string;
  repeat: string | null;
  tough: number;
  left_off: string | null;
  why: string | null;
  frequency: string;
  sort_order: number;
  habit_kind: string;
  unit: string | null;
  check_minutes: number;
  locked: number;
  created_at: string;
  meta: string | null;
  minimum_version: string | null;
  messages: string | null;
  session_minutes: number;
  ready_minutes: number;
  ladder: string | null;
  ladder_index: number;
  pair_with: string | null;
  ask_note: number;
  target_min: number | null;
  target_max: number | null;
  plan_when: string | null;
  plan_action: string | null;
  obstacle: string | null;
  stack_after: number | null;
  scheduled_time: string | null;
  end_time: string | null;
  reminder: number;
  remind_before: number;
  paused_from: string | null;
  paused_until: string | null;
}

function parseMeta(raw: string | null): Meta | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
}

function parseStrings(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0) : [];
  } catch {
    return [];
  }
}

const KINDS = ['item', 'activity', 'habit', 'anchor'] as const;

function rowToHabit(r: HabitRow): Habit {
  let frequency: Frequency;
  try {
    frequency = JSON.parse(r.frequency);
  } catch {
    frequency = { type: 'daily' };
  }
  const kind = (KINDS as readonly string[]).includes(r.kind) ? (r.kind as Habit['kind']) : 'habit';
  const unit: ActivityUnit | null = kind === 'activity' ? (r.unit === 'min' ? 'min' : 'times') : null;
  return {
    id: r.id,
    kind,
    name: r.name,
    repeat: r.repeat === 'days' || r.repeat === 'once' ? r.repeat : kind === 'item' ? 'daily' : null,
    tough: !!r.tough,
    left_off: r.left_off,
    why: r.why,
    frequency,
    order: r.sort_order,
    habit_kind: r.habit_kind === 'avoid' || r.habit_kind === 'cut_back' ? r.habit_kind : 'want',
    unit,
    check_minutes: r.check_minutes || 45,
    locked: !!r.locked,
    created_at: r.created_at,
    meta: parseMeta(r.meta),
    minimum_version: r.minimum_version,
    messages: parseStrings(r.messages),
    session_minutes: r.session_minutes || 15,
    ready_minutes: r.ready_minutes || 3,
    ladder: parseStrings(r.ladder),
    ladder_index: r.ladder_index ?? 0,
    pair_with: r.pair_with,
    ask_note: !!r.ask_note,
    target_min: r.target_min ?? null,
    target_max: r.target_max ?? null,
    plan_when: r.plan_when,
    plan_action: r.plan_action,
    obstacle: r.obstacle,
    stack_after: r.stack_after,
    scheduled_time: r.scheduled_time,
    end_time: r.end_time,
    reminder: !!r.reminder,
    remind_before: r.remind_before ?? 0,
    paused_from: r.paused_from,
    paused_until: r.paused_until,
  };
}

export async function loadHabits(): Promise<Habit[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<HabitRow>('SELECT * FROM habits ORDER BY sort_order, id');
  return rows.map(rowToHabit);
}

export async function loadRecords(): Promise<DayRecord[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<Omit<DayRecord, 'meta'> & { meta: string | null }>(
    'SELECT habit_id, date, status, feeling, timestamp, meta FROM records',
  );
  return rows.map((r) => ({ ...r, meta: parseMeta(r.meta) }));
}

/** Column → value for every field the form can carry (new and kept columns alike). */
function columns(input: HabitInput): Record<string, string | number | null> {
  return {
    kind: input.kind,
    name: input.name,
    // The old section column is NOT NULL with a CHECK, so keep writing a valid (unused) value.
    section: input.frequency.type === 'weekly_count' || input.frequency.type === 'every_n_days' ? 'week' : 'morning',
    repeat: input.repeat,
    tough: input.tough ? 1 : 0,
    left_off: input.left_off,
    why: input.why,
    frequency: JSON.stringify(input.frequency),
    habit_kind: input.habit_kind,
    unit: input.unit,
    check_minutes: input.check_minutes,
    locked: input.locked ? 1 : 0,
    meta: input.meta ? JSON.stringify(input.meta) : null,
    minimum_version: input.minimum_version,
    messages: JSON.stringify(input.messages),
    session_minutes: input.session_minutes,
    ready_minutes: input.ready_minutes,
    ladder: JSON.stringify(input.ladder),
    ladder_index: input.ladder_index,
    pair_with: input.pair_with,
    ask_note: input.ask_note ? 1 : 0,
    target_min: input.target_min,
    target_max: input.target_max,
    plan_when: input.plan_when,
    plan_action: input.plan_action,
    obstacle: input.obstacle,
    stack_after: input.stack_after,
    scheduled_time: input.scheduled_time,
    end_time: input.end_time,
    reminder: input.reminder ? 1 : 0,
    remind_before: input.remind_before,
  };
}

export async function createHabit(input: HabitInput): Promise<number> {
  const db = await getDb();
  const max = await db.getFirstAsync<{ m: number | null }>('SELECT MAX(sort_order) AS m FROM habits');
  const c = { ...columns(input), sort_order: (max?.m ?? -1) + 1, created_at: new Date().toISOString() };
  const keys = Object.keys(c);
  const res = await db.runAsync(
    `INSERT INTO habits (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`,
    ...Object.values(c),
  );
  return res.lastInsertRowId;
}

export async function updateHabit(id: number, input: HabitInput): Promise<void> {
  const db = await getDb();
  const c = columns(input);
  await db.runAsync(
    `UPDATE habits SET ${Object.keys(c)
      .map((k) => `${k} = ?`)
      .join(', ')} WHERE id = ?`,
    ...Object.values(c),
    id,
  );
}

export async function deleteHabit(id: number): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM habits WHERE id = ?', id);
}

export async function setRecord(
  habitId: number,
  date: string,
  status: RecordStatus,
  meta: Meta | null = null,
  /** When it happened (ISO); defaults to now. */
  at: string = new Date().toISOString(),
): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO records (habit_id, date, status, feeling, timestamp, meta) VALUES (?, ?, ?, NULL, ?, ?)
     ON CONFLICT (habit_id, date) DO UPDATE SET status = excluded.status,
       timestamp = excluded.timestamp, meta = excluded.meta`,
    habitId,
    date,
    status,
    at,
    meta ? JSON.stringify(meta) : null,
  );
}

export async function clearRecord(habitId: number, date: string): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM records WHERE habit_id = ? AND date = ?', habitId, date);
}

export async function setRecordMeta(habitId: number, date: string, meta: Meta | null): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    'UPDATE records SET meta = ? WHERE habit_id = ? AND date = ?',
    meta ? JSON.stringify(meta) : null,
    habitId,
    date,
  );
}

export async function loadSettings(): Promise<Record<string, string>> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ key: string; value: string }>('SELECT key, value FROM settings');
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

export async function saveSetting(key: string, value: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
    key,
    value,
  );
}

// --- Backup ---------------------------------------------------------------------------------
// Every table goes into the export, including the ones the app no longer shows.

export { validateBackup, type Backup } from '../lib/backupFormat';

async function userTables(db: SQLite.SQLiteDatabase): Promise<string[]> {
  const rows = await db.getAllAsync<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
  );
  return rows.map((r) => r.name);
}

/** Everything in the database, as plain JSON. */
export async function exportAll(): Promise<Backup> {
  const db = await getDb();
  const tables: Backup['tables'] = {};
  for (const t of await userTables(db))
    tables[t] = await db.getAllAsync<Record<string, unknown>>(`SELECT * FROM "${t}"`);
  return { app: BACKUP_APP, schemaVersion: SCHEMA_VERSION, exportedAt: new Date().toISOString(), tables };
}

/**
 * Replace everything with the backup, in one transaction. Columns are matched by name, so a
 * backup from an older version restores into the current schema (new columns take defaults);
 * a backup from before the v19 redesign is then moved to items the same way an upgrade does.
 * Returns row counts per table.
 */
export async function importAll(backup: Backup): Promise<Record<string, number>> {
  const db = await getDb();
  const tables = await userTables(db);
  // Parents before children (records reference habits).
  const order = [...tables].sort((a, b) => Number(a !== 'habits') - Number(b !== 'habits'));
  const counts: Record<string, number> = {};
  await db.execAsync('PRAGMA foreign_keys = OFF;');
  try {
    await db.withExclusiveTransactionAsync(async (tx) => {
      for (const t of [...order].reverse()) await tx.runAsync(`DELETE FROM "${t}"`);
      for (const t of order) {
        const rows = backup.tables[t];
        if (!Array.isArray(rows)) continue;
        const cols = (await tx.getAllAsync<{ name: string }>(`PRAGMA table_info("${t}")`)).map((c) => c.name);
        let n = 0;
        for (const row of rows) {
          const keys = cols.filter((c) => c in row);
          if (!keys.length) continue;
          await tx.runAsync(
            `INSERT INTO "${t}" (${keys.map((k) => `"${k}"`).join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`,
            ...keys.map((k) => row[k] as SQLite.SQLiteBindValue),
          );
          n++;
        }
        counts[t] = n;
      }
      if (backup.schemaVersion < 19) await migrateToItems(tx as unknown as SqlDb, backup.schemaVersion);
    });
  } finally {
    await db.execAsync('PRAGMA foreign_keys = ON;');
  }
  return counts;
}

// --- Cut-back logs (Tempted?) ---------------------------------------------------------------

export async function loadOccurrences(): Promise<Occurrence[]> {
  const db = await getDb();
  return db.getAllAsync<Occurrence>('SELECT id, habit_id, at, feeling, note FROM occurrences ORDER BY at');
}

export async function addOccurrence(habitId: number, at: string): Promise<number> {
  const db = await getDb();
  const res = await db.runAsync('INSERT INTO occurrences (habit_id, at) VALUES (?, ?)', habitId, at);
  return res.lastInsertRowId;
}

export async function updateOccurrence(
  id: number,
  patch: { feeling?: number | null; note?: string | null },
): Promise<void> {
  const db = await getDb();
  if (patch.feeling !== undefined)
    await db.runAsync('UPDATE occurrences SET feeling = ? WHERE id = ?', patch.feeling, id);
  if (patch.note !== undefined) await db.runAsync('UPDATE occurrences SET note = ? WHERE id = ?', patch.note, id);
}

export async function deleteOccurrence(id: number): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM occurrences WHERE id = ?', id);
}

// --- Stars (one row per item per day) -------------------------------------------------------

export interface Star {
  habit_id: number;
  date: string;
}

export async function loadStars(): Promise<Star[]> {
  const db = await getDb();
  return db.getAllAsync<Star>('SELECT habit_id, date FROM stars ORDER BY date');
}

export async function setStar(habitId: number, date: string, on: boolean): Promise<void> {
  const db = await getDb();
  if (on) await db.runAsync('INSERT OR IGNORE INTO stars (habit_id, date) VALUES (?, ?)', habitId, date);
  else await db.runAsync('DELETE FROM stars WHERE habit_id = ? AND date = ?', habitId, date);
}

/** Persist a new order for the given ids (index = sort_order). */
export async function reorderHabits(ids: number[]): Promise<void> {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    for (let i = 0; i < ids.length; i++) await db.runAsync('UPDATE habits SET sort_order = ? WHERE id = ?', i, ids[i]);
  });
}

export async function setLeftOff(habitId: number, text: string | null): Promise<void> {
  const db = await getDb();
  await db.runAsync('UPDATE habits SET left_off = ? WHERE id = ?', text, habitId);
}

// --- Notification log -------------------------------------------------------------------------

export async function loadNotifLog(): Promise<NotifLogRow[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<Omit<NotifLogRow, 'habit_ids'> & { habit_ids: string }>(
    'SELECT id, type, date, habit_ids, sent_at, opened_at FROM notif_log ORDER BY sent_at',
  );
  return rows
    .filter((r) => (NOTIF_TYPES as readonly string[]).includes(r.type))
    .map((r) => {
      let ids: number[] = [];
      try {
        const v = JSON.parse(r.habit_ids);
        if (Array.isArray(v)) ids = v.filter((x) => typeof x === 'number');
      } catch {}
      return { ...r, type: r.type as NotifType, habit_ids: ids };
    });
}

/**
 * Keep the log in step with what's scheduled: planned notifications are written (or rewritten)
 * with their time; future ones no longer planned are dropped. Rows whose time has passed stay
 * as history (sent).
 */
export async function syncNotifLog(planned: PlannedNotif[], now: Date): Promise<void> {
  const db = await getDb();
  const nowIso = now.toISOString();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `DELETE FROM notif_log WHERE sent_at > ? AND opened_at IS NULL
       AND id NOT IN (${planned.map(() => '?').join(',') || "''"})`,
      nowIso,
      ...planned.map((p) => p.id),
    );
    for (const p of planned) {
      await db.runAsync(
        `INSERT INTO notif_log (id, type, date, habit_ids, sent_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET habit_ids = excluded.habit_ids, sent_at = excluded.sent_at
         WHERE notif_log.sent_at > ?`,
        p.id,
        p.type,
        p.date,
        JSON.stringify(p.habitIds),
        p.at.toISOString(),
        nowIso,
      );
    }
  });
}

/** Tapped, or a button used. */
export async function markNotifOpened(id: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    'UPDATE notif_log SET opened_at = COALESCE(opened_at, ?) WHERE id = ?',
    new Date().toISOString(),
    id,
  );
}

/** Roll items to tomorrow: a "skipped" record for the day (only where nothing is recorded yet). */
export async function rollItems(ids: number[], date: string): Promise<void> {
  const db = await getDb();
  const now = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    for (const id of ids)
      await db.runAsync(
        `INSERT OR IGNORE INTO records (habit_id, date, status, feeling, timestamp, meta) VALUES (?, ?, 'skipped', NULL, ?, NULL)`,
        id,
        date,
        now,
      );
  });
}
