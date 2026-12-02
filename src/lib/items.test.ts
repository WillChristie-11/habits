/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DayRecord, Habit } from '../types';
import {
  blankInput,
  daysLabel,
  doneSummary,
  indexDone,
  itemsFor,
  showsOn,
  timeState,
  todayLayout,
  toInput,
  totalLabel,
  weekSummary,
  activityTint,
  firstWeek,
  nextTint,
  rowTotal,
  scheduleLabel,
  weekStarts,
} from './items';

let nextId = 1;
const item = (extra: Partial<Habit> = {}): Habit => ({
  ...blankInput('item'),
  id: nextId++,
  order: 0,
  created_at: '2026-11-01T08:00:00Z',
  paused_from: null,
  paused_until: null,
  ...extra,
});
const done = (h: Habit, date: string, status: DayRecord['status'] = 'done'): DayRecord => ({
  habit_id: h.id,
  date,
  status,
  feeling: null,
  timestamp: date + 'T09:00:00Z',
  meta: null,
});

// 2026-12-01 is a Tuesday.
const TUE = '2026-12-01';
const WED = '2026-12-02';

test('daily items show every day; "some days" only on their weekdays', () => {
  const daily = item();
  const tueThu = item({ repeat: 'days', frequency: { type: 'specific_days', days: [2, 4] } });
  const idx = indexDone([]);
  assert.equal(showsOn(daily, idx, TUE), true);
  assert.equal(showsOn(tueThu, idx, TUE), true);
  assert.equal(showsOn(tueThu, idx, WED), false);
  assert.equal(daysLabel(tueThu), 'Tue · Thu');
  assert.equal(daysLabel(daily), null);
});

test('once items show until done, then only on the day they were done', () => {
  const open = item({ repeat: 'once' });
  const finished = item({ repeat: 'once' });
  const skippedOnly = item({ repeat: 'once' });
  const idx = indexDone([done(finished, TUE), done(skippedOnly, TUE, 'skipped')]);
  assert.equal(showsOn(open, idx, WED), true);
  assert.equal(showsOn(finished, idx, TUE), true);
  assert.equal(showsOn(finished, idx, WED), false);
  assert.equal(showsOn(skippedOnly, idx, WED), true); // a skip isn't done
});

test('the list keeps the saved order; non-items never show', () => {
  const a = item({ name: 'A', order: 2 });
  const b = item({ name: 'B', order: 1 });
  const o = item({ name: 'Once', repeat: 'once', order: 0 });
  const act = { ...item({ name: 'Run' }), kind: 'activity' as const };
  const cut = { ...item({ name: 'Snack' }), kind: 'habit' as const, habit_kind: 'cut_back' as const };
  const anchor = { ...item({ name: 'Wake up' }), kind: 'anchor' as const };
  assert.deepEqual(
    itemsFor([a, b, o, act, cut, anchor], indexDone([]), TUE).map((h) => h.name),
    ['Once', 'B', 'A'],
  );
});

test('time lines: soon within the hour, past due, later', () => {
  const at = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3));
  assert.equal(timeState('15:00', at('14:20'))?.kind, 'soon');
  assert.match(timeState('15:00', at('14:20'))!.label, /in 40 min$/);
  assert.equal(timeState('14:00', at('14:20'))?.kind, 'past');
  assert.match(timeState('14:00', at('14:20'))!.label, /20 min ago$/);
  assert.match(timeState('12:00', at('14:20'))!.label, /2 h 20 min ago$/);
  assert.equal(timeState('21:30', at('14:20'))?.kind, 'later');
  assert.equal(timeState(null, 0), null);
  assert.equal(totalLabel(45), '45 min');
  assert.equal(totalLabel(120), '2 h');
  assert.equal(totalLabel(90), '1 h 30');
});

test('today: starred tiles, soon items float up, done list and counts', () => {
  const jobs = item({ name: 'Garden plan', tough: true, order: 0 });
  const laundry = item({ name: 'Laundry', order: 1 });
  const library = item({ name: 'Return library books', repeat: 'once', scheduled_time: '15:00', order: 5 });
  const late = item({ name: 'Plan tomorrow', scheduled_time: '21:30', order: 2 });
  const walk = item({ name: 'Walk', order: 3 });
  const run = { ...item({ name: 'Run', unit: 'times' as const }), kind: 'activity' as const };
  const records = [
    { ...done(walk, TUE), timestamp: TUE + 'T08:00:00Z' },
    { ...done(run, TUE), timestamp: TUE + 'T07:00:00Z', meta: { amount: null } },
  ];
  const nowMin = 14 * 60 + 20;
  const l = todayLayout([jobs, laundry, library, late, walk, run], indexDone(records), new Set([jobs.id]), TUE, nowMin);
  assert.deepEqual(
    l.starred.map((h) => h.name),
    ['Garden plan'],
  );
  assert.deepEqual(
    l.list.map((h) => h.name),
    ['Return library books', 'Laundry', 'Plan tomorrow'],
  );
  assert.deepEqual(
    l.done.map((d) => d.habit.name),
    ['Run', 'Walk'],
  );
  assert.equal(l.doneCount, 1); // items only
  assert.equal(l.total, 5);
  assert.equal(doneSummary(l.done, 1), 'Run +1');
});

test('weeks: dots and totals per activity, starred done, which weeks show', () => {
  const piano = {
    ...item({ name: 'Piano', unit: 'min' as const, created_at: '2026-11-01T08:00:00Z' }),
    kind: 'activity' as const,
  };
  const later = { ...item({ name: 'Run', created_at: '2026-12-01T08:00:00Z' }), kind: 'activity' as const };
  const star = item({ name: 'Garden plan' });
  const recs = [
    { ...done(piano, '2026-11-24'), meta: { amount: 30 } },
    { ...done(piano, '2026-11-26'), meta: { amount: 40 } },
    done(star, '2026-11-24'),
  ];
  const stars = [
    { habit_id: star.id, date: '2026-11-24' },
    { habit_id: star.id, date: '2026-11-25' },
  ];
  const idx = indexDone(recs);
  const w = weekSummary([piano, later, star], idx, stars, '2026-11-23', TUE);
  assert.deepEqual(
    w.rows.map((r) => r.habit.name),
    ['Piano'],
  ); // Run didn't exist yet
  assert.deepEqual(w.rows[0].days, [false, true, false, true, false, false, false]);
  assert.equal(w.rows[0].minutes, 70);
  assert.deepEqual(w.starred, { done: 1, total: 2 });
  assert.equal(w.rows[0].total, '2× · 1 h 10');
  assert.deepEqual(weekStarts(TUE, 3), ['2026-11-30', '2026-11-23', '2026-11-16']);
  assert.equal(firstWeek([piano, later, star], recs, stars), '2026-10-26'); // created Nov 1, a Sunday
});

test('tints: chosen, then by name, then the first free one; goals in times or minutes', () => {
  const act = (name: string, extra: Partial<Habit> = {}) => ({
    ...item({ name, ...extra }),
    kind: 'activity' as const,
  });
  const gym = act('Gym');
  const run = act('run');
  const swim = act('Swim', { meta: { tint: 'teal' } });
  const yoga = act('Yoga');
  const list = [gym, run, swim, yoga];
  assert.equal(activityTint(gym, list), 'sage');
  assert.equal(activityTint(run, list), 'slate');
  assert.equal(activityTint(swim, list), 'teal');
  assert.equal(nextTint([gym, run, swim]), 'lavender');
  const goalTimes = act('Gym', { target_max: 4 });
  const goalMin = act('Piano', { target_max: 120, meta: { goalIn: 'min' } });
  const oldGoal = act('Sketching', { unit: 'min', target_max: 3 }); // from before: a count
  assert.equal(rowTotal(goalTimes, 3, 0), '3/4');
  assert.equal(rowTotal(goalMin, 3, 70), '70/120 min');
  assert.equal(rowTotal(oldGoal, 2, 50), '2/3');
  assert.equal(rowTotal(act('Run'), 2, 0), '2×');
  assert.equal(rowTotal(act('Run'), 0, 0), '');
});

test('editing carries every kept column through unchanged', () => {
  const h = item({ ladder: ['x'], plan_when: 'after lunch', target_max: 3, scheduled_time: '07:00' });
  const input = toInput(h);
  assert.deepEqual(input.ladder, ['x']);
  assert.equal(input.plan_when, 'after lunch');
  assert.equal(input.target_max, 3);
  assert.equal(input.scheduled_time, '07:00');
  assert.equal('id' in input, false);
});

test('schedule label: every day, runs of days, single days, once, with the time', () => {
  const at = (extra: Partial<Habit>) => scheduleLabel(item(extra));
  const days = (d: number[], time: string | null = null) =>
    at({ repeat: 'days', frequency: { type: 'specific_days', days: d }, scheduled_time: time });
  assert.match(at({ scheduled_time: '15:00' }), /^Every day · 3:00\sPM$/);
  assert.equal(days([1, 2, 3, 4, 5]), 'Mon–Fri');
  assert.equal(days([1, 3, 5]), 'Mon · Wed · Fri');
  assert.equal(days([6, 0]), 'Sat · Sun');
  assert.equal(days([1, 2, 4, 5, 6, 0]), 'Mon · Tue · Thu–Sun');
  assert.equal(days([0, 1, 2, 3, 4, 5, 6]), 'Every day');
  assert.match(at({ repeat: 'once', scheduled_time: '09:30' }), /^Once · 9:30\sAM$/);
});
