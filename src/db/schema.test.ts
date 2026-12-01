/// <reference types="node" />
// Runs the real upgrade chain on Node's built-in SQLite: builds a v18 database with data shaped
// like the app's, upgrades it to v19, and checks what moved and that nothing was lost.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA_VERSION, upgrade, type SqlDb } from './schema';
import { migrateToItems } from './migrate';

type Bind = string | number | null;

function adapter(raw: DatabaseSync): SqlDb {
  return {
    async execAsync(sql) {
      raw.exec(sql);
    },
    async runAsync(sql, ...params: Bind[]) {
      const r = raw.prepare(sql).run(...params);
      return { lastInsertRowId: Number(r.lastInsertRowid), changes: Number(r.changes) };
    },
    async getAllAsync<T>(sql: string, ...params: Bind[]) {
      return raw.prepare(sql).all(...params) as T[];
    },
    async getFirstAsync<T>(sql: string, ...params: Bind[]) {
      return (raw.prepare(sql).get(...params) as T | undefined) ?? null;
    },
    async withTransactionAsync(fn) {
      raw.exec('BEGIN');
      try {
        await fn();
        raw.exec('COMMIT');
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      }
    },
  };
}

const NOW = '2026-11-20T08:00:00.000Z';

async function v18Database() {
  const raw = new DatabaseSync(':memory:');
  const db = adapter(raw);
  await upgrade(db, 0, 18);
  const habit = (cols: Record<string, Bind>) => {
    const c = { section: 'morning', frequency: '{"type":"daily"}', created_at: NOW, ...cols };
    const keys = Object.keys(c);
    return Number(
      raw
        .prepare(`INSERT INTO habits (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`)
        .run(...(Object.values(c) as Bind[])).lastInsertRowid,
    );
  };
  const record = (id: number, date: string, status = 'done', meta: string | null = null) =>
    raw
      .prepare('INSERT INTO records (habit_id, date, status, timestamp, meta) VALUES (?, ?, ?, ?, ?)')
      .run(id, date, status, NOW, meta);

  const ids = {
    wake: habit({ kind: 'anchor', name: 'Wake up', scheduled_time: '07:00' }),
    read: habit({ kind: 'habit', name: 'Read', habit_kind: 'want', why: 'Calm' }),
    lift: habit({
      kind: 'habit',
      name: 'Lift',
      habit_kind: 'want',
      frequency: '{"type":"specific_days","days":[1,3,5]}',
    }),
    piano: habit({
      kind: 'habit',
      name: 'Piano',
      habit_kind: 'want',
      frequency: '{"type":"weekly_count","count":3}',
    }),
    plants: habit({
      kind: 'habit',
      name: 'Water plants',
      habit_kind: 'want',
      frequency: '{"type":"every_n_days","n":3}',
    }),
    jobs: habit({
      kind: 'habit',
      name: 'Garden plan',
      habit_kind: 'avoid',
      why: 'Finish the novel draft',
      // An empty step is skipped by the app, so index 1 is "Write one scene".
      ladder: '["Open the draft", "", "Write one scene", "Edit chapter 1"]',
      ladder_index: 1,
    }),
    paperwork: habit({ kind: 'habit', name: 'Paperwork', habit_kind: 'avoid', ladder: '["One"]', ladder_index: 1 }),
    snack: habit({ kind: 'habit', name: 'Snacking', habit_kind: 'cut_back', locked: 1 }),
    run: habit({ kind: 'activity', name: 'Run', unit: 'mi', target_max: 3 }),
    sketching: habit({ kind: 'activity', name: 'Sketching', unit: 'min' }),
    bike: habit({ kind: 'activity', name: 'Bike', unit: null }),
  };
  record(ids.wake, '2026-11-18', 'done', '{"wokeAt":"2026-11-18T06:55:00Z"}');
  record(ids.read, '2026-11-18');
  record(ids.read, '2026-11-19', 'skipped');
  record(ids.lift, '2026-11-18');
  record(ids.jobs, '2026-11-18', 'done', '{"session":{"minutes":25},"dreadBefore":4,"feltScore":2}');
  record(ids.run, '2026-11-17', 'done', '{"type":"run","amount":3.1,"unit":"mi"}');
  record(ids.run, '2026-11-19', 'done', '{"type":"run","amount":null,"unit":"mi"}');
  record(ids.sketching, '2026-11-19', 'done', '{"type":"sketching","amount":30,"unit":"min"}');
  record(ids.bike, '2026-11-19', 'done', '{"type":"bike","amount":null,"unit":null}');
  raw.prepare('INSERT INTO occurrences (habit_id, at, feeling) VALUES (?, ?, 2)').run(ids.snack, NOW);
  raw.prepare("INSERT INTO priorities (text, created_on, done_on) VALUES ('Book a haircut', '2026-11-18', NULL)").run();
  raw
    .prepare("INSERT INTO priorities (text, created_on, done_on) VALUES ('Book dentist', '2026-11-17', '2026-11-19')")
    .run();
  raw.prepare("INSERT INTO pages (date, text, updated_at) VALUES ('2026-11-18', 'A good day', ?)").run(NOW);
  raw.prepare("INSERT INTO goals (name, links, created_at) VALUES ('Novel draft', '[]', ?)").run(NOW);
  raw.prepare("INSERT INTO weeks (week_start, intention, updated_at) VALUES ('2026-11-16', 'Write', ?)").run(NOW);
  raw.exec('PRAGMA user_version = 18');
  return { raw, db, ids };
}

const row = (raw: DatabaseSync, id: number) =>
  raw.prepare('SELECT * FROM habits WHERE id = ?').get(id) as Record<string, Bind>;

test('v18 → v19 moves habits, priorities and activities and keeps everything else', async () => {
  const { raw, db, ids } = await v18Database();
  const before = raw.prepare('SELECT COUNT(*) AS n FROM records').get() as { n: number };

  const report = await upgrade(db, 18);
  assert.equal((raw.prepare('PRAGMA user_version').get() as { user_version: number }).user_version, SCHEMA_VERSION);
  assert.ok(report);

  // Habits → items
  assert.deepEqual(
    [ids.read, ids.lift, ids.piano, ids.plants].map((id) => [row(raw, id).kind, row(raw, id).repeat]),
    [
      ['item', 'daily'],
      ['item', 'days'],
      ['item', 'daily'],
      ['item', 'daily'],
    ],
  );
  assert.equal(row(raw, ids.lift).frequency, '{"type":"specific_days","days":[1,3,5]}');
  assert.equal(row(raw, ids.piano).frequency, '{"type":"weekly_count","count":3}'); // kept on record
  assert.equal(row(raw, ids.read).why, 'Calm');

  // Avoid → tough, why kept, left off = the current ladder step
  assert.equal(row(raw, ids.jobs).tough, 1);
  assert.equal(row(raw, ids.jobs).why, 'Finish the novel draft');
  assert.equal(row(raw, ids.jobs).left_off, 'Write one scene');
  assert.equal(row(raw, ids.paperwork).left_off, null); // ladder finished: no line
  assert.equal(row(raw, ids.read).tough, 0);

  // Cut-back and anchors untouched
  assert.equal(row(raw, ids.snack).kind, 'habit');
  assert.equal(row(raw, ids.snack).habit_kind, 'cut_back');
  assert.equal(row(raw, ids.wake).kind, 'anchor');

  // Priorities → once items (+ a done record on the day it was checked); table kept
  const once = raw.prepare("SELECT * FROM habits WHERE repeat = 'once' ORDER BY id").all() as Record<string, Bind>[];
  assert.deepEqual(
    once.map((o) => [o.kind, o.name]),
    [
      ['item', 'Book a haircut'],
      ['item', 'Book dentist'],
    ],
  );
  const dentist = raw.prepare('SELECT * FROM records WHERE habit_id = ?').all(once[1].id) as Record<string, Bind>[];
  assert.deepEqual(
    dentist.map((r) => [r.date, r.status]),
    [['2026-11-19', 'done']],
  );
  assert.equal(raw.prepare('SELECT * FROM records WHERE habit_id = ?').all(once[0].id).length, 0);
  assert.equal((raw.prepare('SELECT COUNT(*) AS n FROM priorities').get() as { n: number }).n, 2);

  // Activities: miles / none → times without the amount; minutes keep theirs
  assert.equal(row(raw, ids.run).unit, 'times');
  assert.equal(row(raw, ids.bike).unit, 'times');
  assert.equal(row(raw, ids.sketching).unit, 'min');
  const meta = (id: number, date: string) =>
    JSON.parse(
      (raw.prepare('SELECT meta FROM records WHERE habit_id = ? AND date = ?').get(id, date) as { meta: string }).meta,
    );
  assert.deepEqual(meta(ids.run, '2026-11-17'), { type: 'run', unit: 'times' });
  assert.deepEqual(meta(ids.sketching, '2026-11-19'), { type: 'sketching', amount: 30, unit: 'min' });

  // Nothing lost: every old record is still there, plus one for the done priority
  const after = raw.prepare('SELECT COUNT(*) AS n FROM records').get() as { n: number };
  assert.equal(after.n, before.n + 1);
  assert.deepEqual(meta(ids.jobs, '2026-11-18'), { session: { minutes: 25 }, dreadBefore: 4, feltScore: 2 });

  // The report, also saved in settings
  assert.deepEqual(report.items, {
    daily: 3, // Read + the two tough ones
    specificDays: 1,
    weeklyToDaily: 1,
    everyNToDaily: 1,
    tough: 2,
    leftOff: 1,
  });
  assert.equal(report.itemRecords, 4);
  assert.equal(report.once, 2);
  assert.equal(report.onceDone, 1);
  assert.equal(report.activities, 3);
  assert.equal(report.activitiesToTimes, 2);
  assert.equal(report.activityLogs, 4);
  assert.equal(report.amountsDropped, 1);
  assert.equal(report.cutBack, 1);
  assert.equal(report.cutBackLogs, 1);
  assert.equal(report.kept.anchors, 1);
  assert.equal(report.kept.pages, 1);
  assert.equal(report.kept.goals, 1);
  assert.equal(report.kept.weeks, 1);
  const saved = raw.prepare("SELECT value FROM settings WHERE key = 'migration'").get() as { value: string };
  assert.equal(JSON.parse(saved.value).once, 2);
});

test('running the move again (e.g. after restoring an old backup) copies nothing twice', async () => {
  const { raw, db } = await v18Database();
  await upgrade(db, 18);
  const second = await migrateToItems(db, 19);
  assert.equal(second.once, 0);
  assert.equal(second.activitiesToTimes, 0);
  assert.equal((raw.prepare("SELECT COUNT(*) AS n FROM habits WHERE repeat = 'once'").get() as { n: number }).n, 2);
});

test('a new install upgrades from 0 with no anchors and no report', async () => {
  const raw = new DatabaseSync(':memory:');
  const report = await upgrade(adapter(raw), 0);
  assert.equal(report, null);
  assert.equal((raw.prepare('SELECT COUNT(*) AS n FROM habits').get() as { n: number }).n, 0);
  assert.equal(raw.prepare("SELECT value FROM settings WHERE key = 'migration'").get(), undefined);
});
