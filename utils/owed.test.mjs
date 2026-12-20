import assert from 'node:assert/strict';
import { test } from 'node:test';
import { owedList } from './owed.ts';

const shop = (vendorId, shopName, due) => ({ vendorId, shopName, due });
const payee = (id, name, due, extra = {}) => ({ id, name, balance: { due }, overdue: 0, ...extra });

test('lists everyone still owed, shops and other vendors, the largest first, with the total', () => {
  const owed = owedList([shop('s1', 'Sharma Steel', 500), shop('s2', 'Paid Shop', 0)], [payee('p1', 'Local Sand', 900, { overdue: 400 })]);
  assert.equal(owed.total, 1400);
  assert.deepEqual(owed.rows.map((r) => [r.name, r.due, r.overdue, r.href]), [['Local Sand', 900, 400, '/payee/p1'], ['Sharma Steel', 500, 0, '/supplier/s1']]);
});

test('a shop that is also a payee is counted once', () => {
  const owed = owedList([shop('s1', 'Sharma Steel', 500)], [payee('p1', 'Sharma Steel', 500, { vendorId: 's1' })]);
  assert.equal(owed.total, 500);
  assert.equal(owed.rows.length, 1);
});
