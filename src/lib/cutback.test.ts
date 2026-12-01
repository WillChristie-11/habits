/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Occurrence } from '../types';
import { afterFeelingSummary, recentNotes } from './cutback';

const occ = (i: number, feeling: number | null, note: string | null = null): Occurrence => ({
  id: i,
  habit_id: 2,
  at: `2026-11-${String(i).padStart(2, '0')}T20:00:00Z`,
  feeling,
  note,
});

test('cut-back summary: the last 8 rated logs, mostly one or two feelings; recent notes', () => {
  assert.equal(afterFeelingSummary([occ(1, 1)]), null);
  const list = [
    occ(1, 5),
    occ(2, 1),
    occ(3, 2),
    occ(4, 1),
    occ(5, 2),
    occ(6, 1),
    occ(7, 2),
    occ(8, 1),
    occ(9, 2),
    occ(10, null),
  ];
  assert.equal(afterFeelingSummary(list), 'Last 8 times: mostly Drained / Meh');
  assert.equal(afterFeelingSummary([occ(1, 1), occ(2, 1), occ(3, 1), occ(4, 2)]), 'Last 4 times: mostly Drained');
  assert.deepEqual(
    recentNotes([occ(1, 1, 'old'), occ(2, null, ' '), occ(3, 2, 'felt sick'), occ(4, 2, 'tired'), occ(5, 1, 'bored')]),
    ['bored', 'tired', 'felt sick'],
  );
});
