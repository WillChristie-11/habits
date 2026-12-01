// The database schema and its upgrades, kept free of expo-sqlite so the whole chain can be run
// in a unit test (see schema.test.ts). Each upgrade only adds; existing data is kept.
import { migrateToItems, type MigrationReport } from './migrate';

/** The few calls the upgrades need; expo-sqlite's database and the test adapter both provide them. */
export interface SqlDb {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, ...params: (string | number | null)[]): Promise<{ lastInsertRowId: number; changes: number }>;
  getAllAsync<T>(sql: string, ...params: (string | number | null)[]): Promise<T[]>;
  getFirstAsync<T>(sql: string, ...params: (string | number | null)[]): Promise<T | null>;
  withTransactionAsync(fn: () => Promise<void>): Promise<void>;
}

export const SCHEMA_VERSION = 21;

/**
 * Bring the database from `version` up to `target` (default: the current schema). Returns what
 * the v19 redesign moved, when this run included it on existing data.
 */
export async function upgrade(db: SqlDb, version: number, target = SCHEMA_VERSION): Promise<MigrationReport | null> {
  let report: MigrationReport | null = null;
  if (version < 1 && target >= 1) {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS habits (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        section TEXT NOT NULL CHECK (section IN ('morning','evening','week')),
        why TEXT,
        minimum_version TEXT,
        frequency TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        stack_after INTEGER REFERENCES habits(id) ON DELETE SET NULL,
        paused_from TEXT,
        paused_until TEXT,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS records (
        habit_id INTEGER NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
        date TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('done','skipped','missed','paused')),
        feeling INTEGER CHECK (feeling BETWEEN 1 AND 5),
        timestamp TEXT NOT NULL,
        PRIMARY KEY (habit_id, date)
      );
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
  }
  if (version < 2 && target >= 2) {
    // v2: anchors, scheduled times, reminders, and free-form meta for future features.
    await db.withTransactionAsync(async () => {
      await db.execAsync(`
        ALTER TABLE habits ADD COLUMN kind TEXT NOT NULL DEFAULT 'habit';
        ALTER TABLE habits ADD COLUMN scheduled_time TEXT;
        ALTER TABLE habits ADD COLUMN end_time TEXT;
        ALTER TABLE habits ADD COLUMN reminder INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE habits ADD COLUMN remind_before INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE habits ADD COLUMN meta TEXT;
        ALTER TABLE records ADD COLUMN meta TEXT;
      `);
    });
  }
  if (version < 3 && target >= 3) {
    // v3: per-habit motivational messages (JSON array of strings).
    await db.execAsync(`ALTER TABLE habits ADD COLUMN messages TEXT;`);
  }
  if (version < 4 && target >= 4) {
    // v4: want / avoid habits, timed sessions, step ladders, "pair with".
    await db.withTransactionAsync(async () => {
      await db.execAsync(`
        ALTER TABLE habits ADD COLUMN habit_kind TEXT NOT NULL DEFAULT 'want';
        ALTER TABLE habits ADD COLUMN session_minutes INTEGER NOT NULL DEFAULT 15;
        ALTER TABLE habits ADD COLUMN ladder TEXT;
        ALTER TABLE habits ADD COLUMN ladder_index INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE habits ADD COLUMN pair_with TEXT;
      `);
    });
  }
  if (version < 5 && target >= 5) {
    // v5: if-then plan and obstacle plan.
    await db.withTransactionAsync(async () => {
      await db.execAsync(`
        ALTER TABLE habits ADD COLUMN plan_when TEXT;
        ALTER TABLE habits ADD COLUMN plan_action TEXT;
        ALTER TABLE habits ADD COLUMN obstacle TEXT;
      `);
    });
  }
  if (version < 6 && target >= 6) {
    // v6: journal entries (intentions, reflections, weekly reviews, notes to future me).
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        type TEXT NOT NULL CHECK (type IN ('intention','reflection','weekly','note')),
        date TEXT NOT NULL,
        habit_id INTEGER REFERENCES habits(id) ON DELETE SET NULL,
        data TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS entries_by_date ON entries (date);
    `);
  }
  if (version < 7 && target >= 7) {
    // v7: the Journal becomes one free-form page per day. Anything written in v6's structured
    // entries is folded into that day's page (intention first, so it stays the first line).
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS pages (
        date TEXT PRIMARY KEY,
        text TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
    const hasEntries = await db.getFirstAsync<{ n: number }>(
      "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'entries'",
    );
    if (hasEntries?.n) {
      const rows = await db.getAllAsync<{ type: string; date: string; data: string }>(
        `SELECT type, date, data FROM entries
         ORDER BY date, CASE type WHEN 'intention' THEN 0 WHEN 'reflection' THEN 1 WHEN 'weekly' THEN 2 ELSE 3 END, id`,
      );
      const byDate = new Map<string, string[]>();
      for (const r of rows) {
        const lines = entryToLines(r.type, r.data);
        if (!lines.length) continue;
        if (!byDate.has(r.date)) byDate.set(r.date, []);
        byDate.get(r.date)!.push(...lines);
      }
      const now = new Date().toISOString();
      await db.withTransactionAsync(async () => {
        for (const [date, lines] of byDate) {
          await db.runAsync(
            'INSERT OR IGNORE INTO pages (date, text, updated_at) VALUES (?, ?, ?)',
            date,
            lines.join('\n'),
            now,
          );
        }
        await db.execAsync('DROP TABLE entries;');
      });
    }
  }
  if (version < 8 && target >= 8) {
    // v8: per-item "Get ready" countdown length.
    await db.execAsync(`ALTER TABLE habits ADD COLUMN ready_minutes INTEGER NOT NULL DEFAULT 3;`);
  }
  if (version < 9 && target >= 9) {
    // v9: logged activities (unit + soft weekly target) and the weekly intention.
    await db.withTransactionAsync(async () => {
      await db.execAsync(`
        ALTER TABLE habits ADD COLUMN unit TEXT;
        ALTER TABLE habits ADD COLUMN target_min INTEGER;
        ALTER TABLE habits ADD COLUMN target_max INTEGER;
        CREATE TABLE IF NOT EXISTS weeks (
          week_start TEXT PRIMARY KEY,
          intention TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `);
    });
  }
  if (version >= 1 && version < 10 && target >= 10) {
    // v10: Today is grouped by anchors instead of Morning / Evening. Untimed daily habits that
    // were in Morning go under the first anchor before noon; Evening ones become "Anytime".
    // The section column stays (SQLite can't drop it easily) but is no longer read.
    await db.runAsync(
      `UPDATE habits SET stack_after = (
          SELECT a.id FROM habits a WHERE a.kind = 'anchor' AND a.scheduled_time IS NOT NULL AND a.scheduled_time < '12:00'
          ORDER BY a.scheduled_time, a.id LIMIT 1)
       WHERE kind = 'habit' AND section = 'morning' AND stack_after IS NULL AND scheduled_time IS NULL
         AND json_extract(frequency, '$.type') IN ('daily', 'specific_days')`,
    );
  }
  if (version < 11 && target >= 11) {
    // v11: "ask what I did", cut-back habits (follow-up minutes, Face ID lock) and their logs.
    await db.withTransactionAsync(async () => {
      await db.execAsync(`
        ALTER TABLE habits ADD COLUMN ask_note INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE habits ADD COLUMN check_minutes INTEGER NOT NULL DEFAULT 45;
        ALTER TABLE habits ADD COLUMN locked INTEGER NOT NULL DEFAULT 0;
        CREATE TABLE IF NOT EXISTS occurrences (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          habit_id INTEGER NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
          at TEXT NOT NULL,
          feeling INTEGER CHECK (feeling BETWEEN 1 AND 5),
          note TEXT
        );
      `);
    });
  }
  if (version < 12 && target >= 12) {
    // v12: Today's priorities (one-off tasks, never counted).
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS priorities (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        text TEXT NOT NULL,
        created_on TEXT NOT NULL,
        done_on TEXT
      );
    `);
  }
  if (version < 13 && target >= 13) {
    // v13: finished Focus rounds, for the Sunday recap's one Focus line (never counted otherwise).
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS focus_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        date TEXT NOT NULL,
        started_at TEXT NOT NULL,
        minutes INTEGER NOT NULL,
        habit_id INTEGER REFERENCES habits(id) ON DELETE SET NULL
      );
    `);
  }
  if (version < 14 && target >= 14) {
    // v14: Close the day (one row per closed day; every field optional).
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS day_close (
        date TEXT PRIMARY KEY,
        reflection TEXT,
        action TEXT,
        better TEXT,
        closed_at TEXT NOT NULL
      );
    `);
  }
  if (version < 15 && target >= 15) {
    // v15: Not today reasons for avoid habits (never counted against the habit).
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS not_today (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        habit_id INTEGER NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
        date TEXT NOT NULL,
        reason TEXT NOT NULL,
        note TEXT,
        created_at TEXT NOT NULL
      );
    `);
  }
  if (version < 16 && target >= 16) {
    // v16: the nudge log (one row per avoid-habit nudge, keyed by its notification id).
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS nudge_log (
        id TEXT PRIMARY KEY,
        habit_id INTEGER NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
        date TEXT NOT NULL,
        frame TEXT NOT NULL,
        sent_at TEXT NOT NULL,
        opened_at TEXT,
        action TEXT
      );
    `);
  }
  if (version < 17 && target >= 17) {
    // v17: the monthly horizon line, and how last week's intention went (Sunday recap).
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS months (
        month TEXT PRIMARY KEY,
        line TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS week_outcomes (
        week_start TEXT PRIMARY KEY,
        outcome TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
  }
  if (version < 18 && target >= 18) {
    // v18: goals (replace the weekly intention) and steps typed toward them.
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS goals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        why TEXT,
        links TEXT NOT NULL DEFAULT '[]',
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS goal_steps (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        goal_id INTEGER NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
        date TEXT NOT NULL,
        text TEXT NOT NULL,
        priority_id INTEGER,
        status TEXT NOT NULL DEFAULT 'open'
      );
    `);
  }
  if (version < 19 && target >= 19) {
    // v19: the redesign. Habits and priorities become "items" (repeat daily / some days / once;
    // avoid habits are "tough"), activity units become times or minutes. Nothing is deleted:
    // anchors, the journal, goals and the rest stay in the database and in backups, unused.
    await db.withTransactionAsync(async () => {
      await db.execAsync(`
        ALTER TABLE habits ADD COLUMN repeat TEXT;
        ALTER TABLE habits ADD COLUMN tough INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE habits ADD COLUMN left_off TEXT;
      `);
      const r = await migrateToItems(db, version);
      if (version >= 1) report = r;
    });
  }
  if (version < 20 && target >= 20) {
    // v20: stars. An item is starred for one day (a row per item per day), so stars reset at
    // midnight and the Weeks sheet can still count starred items done in past weeks.
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS stars (
        habit_id INTEGER NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
        date TEXT NOT NULL,
        PRIMARY KEY (habit_id, date)
      );
    `);
  }
  if (version < 21 && target >= 21) {
    // v21: the notification log. One row per notification (keyed by its id), written when it's
    // scheduled; it counts as sent once its time passes. opened_at = tapped or a button used.
    // Whether it was acted on (opened, or a related item done within 30 min) and the
    // every-other-day rule are worked out from this and the records (lib/notify.ts).
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS notif_log (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        date TEXT NOT NULL,
        habit_ids TEXT NOT NULL DEFAULT '[]',
        sent_at TEXT NOT NULL,
        opened_at TEXT
      );
    `);
  }
  if (version < target) await db.execAsync(`PRAGMA user_version = ${target}`);
  return report;
}

/** v7: an old structured journal entry as lines of that day's page. */
export function entryToLines(type: string, raw: string): string[] {
  let d: Record<string, string> = {};
  try {
    d = JSON.parse(raw) ?? {};
  } catch {}
  const t = (s?: string) => (s ?? '').trim();
  const lines: string[] = [];
  if (type === 'intention' || type === 'note') {
    if (t(d.text)) lines.push(type === 'note' ? `Note: ${t(d.text)}` : t(d.text));
  } else if (type === 'reflection') {
    if (t(d.wentWell)) lines.push(`Went well: ${t(d.wentWell)}`);
    if (t(d.inTheWay)) lines.push(`Got in the way: ${t(d.inTheWay)}`);
  } else if (type === 'weekly') {
    if (t(d.liked)) lines.push(`Liked this week: ${t(d.liked)}`);
    if (t(d.didntWork)) lines.push(`Didn't work: ${t(d.didntWork)}`);
    if (t(d.changes)) lines.push(`Next week: ${t(d.changes)}`);
  }
  return lines;
}
