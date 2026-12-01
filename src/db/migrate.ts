// v19: the redesign's data move. Plain SQL through the SqlDb interface, so it runs the same on
// the phone (expo-sqlite) and in a unit test (node:sqlite). Safe to run more than once: rows
// already moved are left alone (it also runs after restoring an older backup).
import type { SqlDb } from './schema';

/** What one run moved, saved in settings under `migration` and shown in Settings → Your data. */
export interface MigrationReport {
  at: string;
  fromVersion: number;
  /** Habits that became items, by their old frequency. */
  items: {
    daily: number;
    specificDays: number;
    /** "N times a week" and "every N days" have no equivalent: they repeat daily now (old setting kept). */
    weeklyToDaily: number;
    everyNToDaily: number;
    /** Avoid habits → tough items; how many got a "left off" line from their ladder. */
    tough: number;
    leftOff: number;
  };
  /** Priorities that became one-off items (repeat = once), and how many of them were done. */
  once: number;
  onceDone: number;
  /** Check-offs, skips and sessions on the habits that became items (all kept). */
  itemRecords: number;
  activities: number;
  /** Activities in miles (or no unit) that now count times; logs whose amount was dropped. */
  activitiesToTimes: number;
  activityLogs: number;
  amountsDropped: number;
  /** Cut-back items (Tempted?) and their logs, untouched. */
  cutBack: number;
  cutBackLogs: number;
  /** Rows left in the database, unused: anchors and the retired features' tables. */
  kept: Record<string, number>;
}

const KEPT_TABLES = [
  'pages',
  'weeks',
  'day_close',
  'not_today',
  'nudge_log',
  'months',
  'week_outcomes',
  'goals',
  'goal_steps',
  'focus_log',
  'priorities',
] as const;

function parseJson(raw: string | null): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

const asObject = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/** The app read ladders with empty steps dropped, so the index counts only real steps. */
function ladderStep(raw: string | null, index: number): string | null {
  const v = parseJson(raw);
  if (!Array.isArray(v)) return null;
  const steps = v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
  return steps[index]?.trim() || null;
}

/** Local noon of a 'YYYY-MM-DD' day, as ISO (so the day reads back the same in this time zone). */
function noonIso(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12).toISOString();
}

export async function migrateToItems(db: SqlDb, fromVersion: number): Promise<MigrationReport> {
  const report: MigrationReport = {
    at: new Date().toISOString(),
    fromVersion,
    items: { daily: 0, specificDays: 0, weeklyToDaily: 0, everyNToDaily: 0, tough: 0, leftOff: 0 },
    once: 0,
    onceDone: 0,
    itemRecords: 0,
    activities: 0,
    activitiesToTimes: 0,
    activityLogs: 0,
    amountsDropped: 0,
    cutBack: 0,
    cutBackLogs: 0,
    kept: {},
  };

  // 1. Want and avoid habits → items. Cut-back habits stay as they are (Tempted?).
  const habits = await db.getAllAsync<{
    id: number;
    frequency: string;
    habit_kind: string;
    ladder: string | null;
    ladder_index: number | null;
    left_off: string | null;
  }>(
    `SELECT id, frequency, habit_kind, ladder, ladder_index, left_off FROM habits
     WHERE kind = 'habit' AND habit_kind IN ('want', 'avoid')`,
  );
  for (const h of habits) {
    const f = asObject(parseJson(h.frequency));
    const days = Array.isArray(f.days) ? f.days.filter((d) => typeof d === 'number') : [];
    let repeat: 'daily' | 'days' = 'daily';
    if (f.type === 'specific_days' && days.length) {
      repeat = 'days';
      report.items.specificDays++;
    } else if (f.type === 'weekly_count') report.items.weeklyToDaily++;
    else if (f.type === 'every_n_days') report.items.everyNToDaily++;
    else report.items.daily++;

    const tough = h.habit_kind === 'avoid';
    let leftOff = h.left_off;
    if (tough) {
      report.items.tough++;
      leftOff = leftOff ?? ladderStep(h.ladder, h.ladder_index ?? 0);
      if (leftOff) report.items.leftOff++;
    }
    // The frequency column is left as it was, so "3 times a week" etc. is still on record.
    await db.runAsync(
      `UPDATE habits SET kind = 'item', repeat = ?, tough = ?, left_off = ? WHERE id = ?`,
      repeat,
      tough ? 1 : 0,
      leftOff,
      h.id,
    );
    const n = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM records WHERE habit_id = ?', h.id);
    report.itemRecords += n?.n ?? 0;
  }

  // 2. Priorities → one-off items. The priorities table is kept; each new item remembers its
  //    priority's id so a second run doesn't copy it again.
  const metas = await db.getAllAsync<{ meta: string | null }>("SELECT meta FROM habits WHERE kind = 'item'");
  const copied = new Set(
    metas.map((r) => asObject(parseJson(r.meta)).fromPriority).filter((x) => typeof x === 'number'),
  );
  const priorities = await db.getAllAsync<{ id: number; text: string; created_on: string; done_on: string | null }>(
    'SELECT id, text, created_on, done_on FROM priorities ORDER BY id',
  );
  const maxOrder = await db.getFirstAsync<{ m: number | null }>('SELECT MAX(sort_order) AS m FROM habits');
  let order = (maxOrder?.m ?? -1) + 1;
  for (const p of priorities) {
    if (copied.has(p.id) || !p.text?.trim()) continue;
    const res = await db.runAsync(
      `INSERT INTO habits (kind, name, section, frequency, sort_order, repeat, created_at, meta)
       VALUES ('item', ?, 'morning', '{"type":"daily"}', ?, 'once', ?, ?)`,
      p.text.trim(),
      order++,
      noonIso(p.created_on),
      JSON.stringify({ fromPriority: p.id, createdOn: p.created_on }),
    );
    report.once++;
    if (p.done_on) {
      await db.runAsync(
        `INSERT OR IGNORE INTO records (habit_id, date, status, feeling, timestamp, meta)
         VALUES (?, ?, 'done', NULL, ?, NULL)`,
        res.lastInsertRowId,
        p.done_on,
        noonIso(p.done_on),
      );
      report.onceDone++;
    }
  }

  // 3. Activities: only "times" or "minutes". Miles (and no unit) become times; their logged
  //    amounts are dropped. The logs themselves (one per day) are kept.
  const activities = await db.getAllAsync<{ id: number; unit: string | null }>(
    "SELECT id, unit FROM habits WHERE kind = 'activity'",
  );
  report.activities = activities.length;
  for (const a of activities) {
    const logs = await db.getAllAsync<{ date: string; meta: string | null }>(
      'SELECT date, meta FROM records WHERE habit_id = ?',
      a.id,
    );
    report.activityLogs += logs.length;
    if (a.unit === 'min' || a.unit === 'times') continue;
    report.activitiesToTimes++;
    await db.runAsync("UPDATE habits SET unit = 'times' WHERE id = ?", a.id);
    for (const l of logs) {
      const meta = asObject(parseJson(l.meta));
      if (!l.meta) continue;
      if (meta.amount != null) report.amountsDropped++;
      delete meta.amount;
      meta.unit = 'times';
      await db.runAsync(
        'UPDATE records SET meta = ? WHERE habit_id = ? AND date = ?',
        JSON.stringify(meta),
        a.id,
        l.date,
      );
    }
  }

  // 4. What stays as it was.
  const count = async (sql: string) => (await db.getFirstAsync<{ n: number }>(sql))?.n ?? 0;
  report.cutBack = await count("SELECT COUNT(*) AS n FROM habits WHERE kind = 'habit' AND habit_kind = 'cut_back'");
  report.cutBackLogs = await count('SELECT COUNT(*) AS n FROM occurrences');
  report.kept.anchors = await count("SELECT COUNT(*) AS n FROM habits WHERE kind = 'anchor'");
  for (const t of KEPT_TABLES) {
    const exists = await count(`SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = '${t}'`);
    report.kept[t] = exists ? await count(`SELECT COUNT(*) AS n FROM "${t}"`) : 0;
  }

  // A brand-new install has nothing to report.
  if (fromVersion >= 1)
    await db.runAsync(
      `INSERT INTO settings (key, value) VALUES ('migration', ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
      JSON.stringify(report),
    );
  return report;
}
