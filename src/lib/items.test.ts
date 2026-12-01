/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DayRecord, Habit } from '../types';
import { blankInput, daysLabel, indexDone, itemsFor, showsOn, toInput } from './items';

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

test('the list: repeating items first, then one-offs; non-items never', () => {
  const a = item({ name: 'A', order: 2 });
  const b = item({ name: 'B', order: 1 });
  const o = item({ name: 'Once', repeat: 'once', order: 0 });
  const act = { ...item({ name: 'Run' }), kind: 'activity' as const };
  const cut = { ...item({ name: 'Snack' }), kind: 'habit' as const, habit_kind: 'cut_back' as const };
  const anchor = { ...item({ name: 'Wake up' }), kind: 'anchor' as const };
  assert.deepEqual(
    itemsFor([a, b, o, act, cut, anchor], indexDone([]), TUE).map((h) => h.name),
    ['B', 'A', 'Once'],
  );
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
