import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attendanceDays, dayLabel, projectSummary, restRows, rupees } from './workCostView.ts';

test('restRows: the money outside any work, empty lines left out', () => {
  const rows = restRows({ total: 450, noWork: { total: 100, materials: [] }, stock: 200, equipment: 0, otherCost: 0, labour: 150 });
  assert.deepEqual(rows.map((r) => [r.key, r.value]), [['noWork', 100], ['stock', 200], ['labour', 150]]);
});

test('attendanceDays: one row a day, the latest first', () => {
  const days = attendanceDays([
    { _id: 'a', addedAt: '2026-12-08T06:00:00.000Z' },
    { _id: 'b', addedAt: '2026-12-09T06:00:00.000Z' },
    { _id: 'c', addedAt: '2026-12-08T08:00:00.000Z' },
  ]);
  assert.deepEqual(days.map((d) => d.entries.map((e) => e._id)), [['b'], ['a', 'c']]);
});

test('dayLabel and rupees', () => {
  assert.equal(dayLabel(null), 'No date');
  assert.match(dayLabel('2026-12-08T06:00:00.000Z'), /8 Dec 2026/);
  assert.equal(rupees(12345650), '₹1,23,456.5');
});

test('projectSummary: material and labour cards add up to the total', () => {
  const s = projectSummary({
    total: 1000,
    works: [
      { material: 300, contractorCost: 200, teamLabour: 50 },
      { material: 0, contractorCost: 0, teamLabour: 0 },
    ],
    rest: { total: 450, noWork: { total: 100, materials: [] }, stock: 150, equipment: 30, otherCost: 20, labour: 150 },
  });
  assert.deepEqual(s, { material: 400, labour: 400, stock: 150, equipment: 30, otherCost: 20 });
  assert.equal(s.material + s.labour + s.stock + s.equipment + s.otherCost, 1000);
});
