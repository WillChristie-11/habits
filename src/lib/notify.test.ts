/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DayRecord, Habit } from '../types';
import { blankInput, indexDone, indexRolled } from './items';
import {
  cadenceNote,
  cadences,
  DEFAULT_NOTIFS,
  offer,
  planNotifications,
  withinBudget,
  type NotifLogRow,
  type PlanInput,
  type PlannedNotif,
} from './notify';

let nextId = 1;
const item = (extra: Partial<Habit> = {}): Habit => ({
  ...blankInput('item'),
  id: nextId++,
  name: `Item ${nextId}`,
  order: 0,
  created_at: '2026-11-01T08:00:00',
  paused_from: null,
  paused_until: null,
  ...extra,
});
const activity = (extra: Partial<Habit> = {}): Habit => ({ ...item(extra), kind: 'activity', unit: 'times', ...extra });
const rec = (h: Habit, date: string, at: string, status: DayRecord['status'] = 'done'): DayRecord => ({
  habit_id: h.id,
  date,
  status,
  feeling: null,
  timestamp: at,
  meta: null,
});

// Tuesday 1 December 2026, 7:00 in the morning (local time).
const NOW = new Date(2026, 11, 1, 7, 0);
const TODAY = '2026-12-01';

function plan(habits: Habit[], extra: Partial<PlanInput> = {}): PlannedNotif[] {
  const records = extra.records ?? [];
  return planNotifications({
    habits,
    records,
    done: indexDone(records),
    rolled: indexRolled(records),
    starredToday: new Set(),
    settings: DEFAULT_NOTIFS,
    log: [],
    now: NOW,
    ...extra,
  });
}
const on = (list: PlannedNotif[], date: string) => list.filter((n) => n.date === date);
const types = (list: PlannedNotif[]) => list.map((n) => n.type);

const FORBIDDEN = /time to|missed|streak|%|don't forget|!/i;

test('a full day: morning, midday, tough, timed, evening, catch-up — worded as offers with reasons', () => {
  const jobs = item({ name: 'Garden plan', tough: true, why: 'Tomatoes by August', left_off: 'seed order' });
  const piano = item({ name: 'Piano', why: 'Play one song all the way through' });
  const call = item({ name: 'Book a haircut', repeat: 'once', scheduled_time: '15:00' });
  const gym = activity({ name: 'Gym', target_max: 3 });
  const list = on(plan([jobs, piano, call, gym], { starredToday: new Set([piano.id]) }), TODAY);
  // 6 candidates for a 5 budget: midday is the first to go.
  assert.deepEqual(types(list), ['morning', 'timed', 'tough', 'evening', 'catchup']);
  const morning = list[0];
  assert.equal(morning.title, 'Today: 3 things.');
  assert.match(morning.body, /^Starred: Piano — “Play one song all the way through”\.$/);
  const tough = list.find((n) => n.type === 'tough')!;
  assert.match(
    tough.body,
    /^Garden plan(: you left off at seed order|\? You said: “Tomatoes by August”)\. A small bit now\?$/,
  );
  assert.deepEqual(tough.buttons, [{ id: 'done', title: 'Done' }]);
  assert.deepEqual(tough.habitIds, [jobs.id]);
  const timed = list.find((n) => n.type === 'timed')!;
  assert.equal(timed.at.getHours() * 60 + timed.at.getMinutes(), 14 * 60 + 50); // 10 minutes before
  const evening = list.find((n) => n.type === 'evening')!;
  assert.equal(evening.title, '3 left.');
  assert.match(evening.body, /Do one now, or let them roll to tomorrow\?$/);
  assert.deepEqual(evening.buttons, [{ id: 'roll', title: 'Roll to tomorrow' }]);
  const catchup = list.find((n) => n.type === 'catchup')!;
  assert.equal(catchup.title, 'Did any of these happen today?');
  assert.deepEqual(catchup.buttons, [{ id: `log-${gym.id}`, title: 'Gym' }]);
  for (const n of list) assert.doesNotMatch(`${n.title} ${n.body}`, FORBIDDEN);
});

test('budget: never more than 5; drop midday, then tough, then morning, then the latest timed', () => {
  const n = (type: PlannedNotif['type'], h: number): PlannedNotif => ({
    id: `${type}-${h}`,
    type,
    date: TODAY,
    at: new Date(2026, 11, 1, h),
    title: '',
    body: '',
    habitIds: [],
  });
  const day = [
    n('morning', 8),
    n('midday', 13),
    n('tough', 15),
    n('evening', 20),
    n('catchup', 21),
    n('timed', 9),
    n('timed', 18),
  ];
  assert.deepEqual(types(withinBudget(day)).sort(), ['catchup', 'evening', 'morning', 'timed', 'timed'].sort());
  const crowded = [...day, n('timed', 10), n('timed', 11)];
  const kept = withinBudget(crowded);
  assert.equal(kept.length, 5);
  assert.deepEqual(
    types(kept).filter((t) => t !== 'timed'),
    ['evening', 'catchup'],
  );
  assert.deepEqual(
    kept.filter((x) => x.type === 'timed').map((x) => x.at.getHours()),
    [9, 10, 11],
  );
});

test('nothing open: no morning, no evening; done and rolled items are not open', () => {
  const a = item({ name: 'Laundry', why: 'Clean shirts' });
  const b = item({ name: 'Dishes', why: 'A clear counter' });
  const records = [rec(a, TODAY, '2026-12-01T06:00:00'), rec(b, TODAY, '2026-12-01T06:30:00', 'skipped')];
  assert.deepEqual(types(on(plan([a, b], { records }), TODAY)), []);
  // Tomorrow both are back.
  assert.ok(types(on(plan([a, b], { records }), '2026-12-02')).includes('morning'));
});

test('no reason, no invented one: midday and tough need a why or a left-off line', () => {
  const bare = item({ name: 'Paperwork', tough: true });
  const list = on(plan([bare], { starredToday: new Set([bare.id]) }), TODAY);
  assert.deepEqual(types(list), ['morning', 'evening']);
  assert.equal(list[0].body, 'Open the list?');
});

test('wording rotates: the same item is not worded the same way two days running', () => {
  const h = item({ name: 'Piano', why: 'Play one song all the way through', tough: true, left_off: 'chapter 3' });
  const days = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'];
  const words = days.map((d) => offer(h, d)!.body);
  for (let i = 1; i < words.length; i++) assert.notEqual(words[i], words[i - 1]);
  for (const w of words) assert.doesNotMatch(w, FORBIDDEN);
});

test('learning: 5 ignored in a row → every other day; acting on one brings it back to daily', () => {
  const h = item({ name: 'Piano', why: 'Read' });
  const row = (date: string, opened = false): NotifLogRow => ({
    id: `n-midday-${date}`,
    type: 'midday',
    date,
    habit_ids: [h.id],
    sent_at: `${date}T13:00:00`,
    opened_at: opened ? `${date}T13:05:00` : null,
  });
  const ignored = ['2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30'].map((d) => row(d));
  let c = cadences(ignored, [], NOW).midday;
  assert.equal(c.mode, 'alternate');
  assert.equal(cadenceNote('midday', c), "Midday: every other day — you've been skipping it");
  // Sent yesterday, so not today; tomorrow it goes again.
  const starred = { starredToday: new Set([h.id]), log: ignored };
  assert.ok(!types(on(plan([h], starred), TODAY)).includes('midday'));
  // Doing the item within 30 minutes of the last one counts as acting on it.
  const doneSoon = [rec(h, '2026-11-30', '2026-11-30T13:20:00')];
  c = cadences(ignored, doneSoon, NOW).midday;
  assert.equal(c.mode, 'daily');
  // …but not 2 hours later.
  assert.equal(cadences(ignored, [rec(h, '2026-11-30', '2026-11-30T15:00:00')], NOW).midday.mode, 'alternate');
  assert.equal(cadences([...ignored.slice(0, 4), row('2026-11-30', true)], [], NOW).midday.mode, 'daily');
});

test('pause all today: nothing today, tomorrow as usual; past times are not scheduled', () => {
  const h = item({ name: 'Read', why: 'Calm', scheduled_time: '06:30' });
  const paused = plan([h], { settings: { ...DEFAULT_NOTIFS, pausedOn: TODAY } });
  assert.equal(on(paused, TODAY).length, 0);
  assert.ok(on(paused, '2026-12-02').length > 0);
  // 6:20 has passed at 7:00
  assert.ok(!on(plan([h]), TODAY).some((n) => n.type === 'timed'));
  // switched off on the item
  const quiet = item({ name: 'Call', scheduled_time: '15:00', meta: { remind: false } });
  assert.ok(!plan([quiet]).some((n) => n.type === 'timed'));
});

test('catch-up: only activities under their weekly goal, not logged today, up to 4', () => {
  const acts = ['A', 'B', 'C', 'D', 'E'].map((name) => activity({ name, target_max: 2 }));
  const met = activity({ name: 'Met', target_max: 1 });
  const noGoal = activity({ name: 'Free' });
  const records = [rec(met, '2026-11-30', '2026-11-30T08:00:00')];
  const c = on(plan([...acts, met, noGoal], { records }), TODAY).find((n) => n.type === 'catchup')!;
  assert.deepEqual(
    c.buttons!.map((b) => b.title),
    ['A', 'B', 'C', 'D'],
  );
});

test('shortcuts: one line per item with a why, then each activity', async () => {
  const { shortcutLines } = await import('./notify');
  const piano = item({ name: 'Piano', why: 'So I can play one song all the way through', order: 1 });
  const laundry = item({ name: 'Laundry', order: 0 });
  const gym = activity({ name: 'Gym' });
  assert.deepEqual(shortcutLines([gym, laundry, piano]), [
    'Piano? So I can play one song all the way through',
    'Gym instead?',
  ]);
});
