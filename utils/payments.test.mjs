// Run: npm test (node --test utils/*.test.mjs)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  moneyText, dueBucket, groupToPay, rangeOf, paymentsParams, payeesParams, tabTotal, methodLabel, canReverse,
  appendPage, paymentLine, allocationLine, reverseBody, newRequestId, paidByLine, exportRowsOf, METHODS, openPromises, promiseTiming,
} from './payments.ts';

const NOW = new Date(2026, 11, 18, 10, 0, 0); // 18 Dec 2026, local time
const payee = (name, due, extra = {}) => ({ id: name, type: 'vendor', name, balance: { billed: due, paid: 0, due, advance: 0, awaitingApproval: 0 }, overdue: 0, ...extra });

test('paise show as rupees with Indian grouping, never ₹NaN', () => {
  assert.equal(moneyText(48500000), '₹4,85,000');
  assert.equal(moneyText(0), '₹0');
  assert.equal(moneyText(1250), '₹12.50');
  assert.equal(moneyText(-500000), '-₹5,000');
  assert.equal(moneyText(null), '');
  assert.equal(moneyText(undefined), '');
  assert.equal(moneyText(NaN), '');
});

test('a payee goes under its earliest pay-by date', () => {
  assert.equal(dueBucket(payee('A', 100, { nextDue: '2026-12-10T00:00:00.000Z', overdue: 100 }), NOW), 'overdue');
  assert.equal(dueBucket(payee('B', 100, { nextDue: new Date(2026, 11, 18).toISOString() }), NOW), 'week'); // today
  assert.equal(dueBucket(payee('C', 100, { nextDue: new Date(2026, 11, 25).toISOString() }), NOW), 'week'); // day 7
  assert.equal(dueBucket(payee('D', 100, { nextDue: new Date(2026, 11, 26).toISOString() }), NOW), 'later');
  assert.equal(dueBucket(payee('E', 100), NOW), 'noDate');
  assert.equal(dueBucket(payee('F', 100, { nextDue: 'garbage' }), NOW), 'noDate');
});

test('To pay: only payees with money due, grouped, biggest first, each group with its total', () => {
  const rows = [
    payee('Small', 100, { nextDue: '2026-12-01T00:00:00.000Z' }),
    payee('Big', 900, { nextDue: '2026-12-02T00:00:00.000Z' }),
    payee('Settled', 0, { nextDue: '2026-12-02T00:00:00.000Z' }),
    payee('Soon', 50, { nextDue: new Date(2026, 11, 20).toISOString() }),
    payee('Undated', 70),
  ];
  const groups = groupToPay(rows, NOW);
  assert.deepEqual(groups.map((g) => [g.key, g.title, g.total, g.rows.map((r) => r.name)]), [
    ['overdue', 'Overdue', 1000, ['Big', 'Small']],
    ['week', 'Next 7 days', 50, ['Soon']],
    ['noDate', 'No pay-by date', 70, ['Undated']],
  ]);
});

test('date ranges for the filter', () => {
  assert.deepEqual(rangeOf('all', NOW), {});
  assert.deepEqual(rangeOf('month', NOW), { from: '2026-12-01', to: '2026-12-31' });
  assert.deepEqual(rangeOf('30days', NOW), { from: '2026-11-18', to: '2026-12-18' });
  assert.deepEqual(rangeOf('lastMonth', NOW), { from: '2026-11-01', to: '2026-11-30' });
  assert.deepEqual(rangeOf('lastMonth', new Date(2026, 0, 5)), { from: '2025-12-01', to: '2025-12-31' });
});

test('the request leaves out empty filters and sends the site and method', () => {
  assert.deepEqual(paymentsParams('c1', { projectId: null, method: null, range: 'all' }, 2), { clientId: 'c1', page: 2, limit: 20 });
  assert.deepEqual(
    paymentsParams('c1', { projectId: 'p1', method: 'upi', range: 'month' }, 1, NOW),
    { clientId: 'c1', projectId: 'p1', method: 'upi', from: '2026-12-01', to: '2026-12-31', page: 1, limit: 20 }
  );
  assert.deepEqual(payeesParams('c1', 'vendor', { projectId: 'p1' }, 1), { clientId: 'c1', type: 'vendor', projectId: 'p1', sort: 'due', page: 1, limit: 30 });
  assert.deepEqual(payeesParams('c1', 'contractor', { projectId: null, q: ' ram ' }, 3), { clientId: 'c1', type: 'contractor', q: 'ram', sort: 'due', page: 3, limit: 30 });
});

test('every tab shows its own total; You owe is what the Vendors and Contractors tabs add up to', () => {
  const overview = { owe: 1650, vendors: { due: 1150 }, contractors: { due: 500 } };
  assert.equal(tabTotal('toPay', overview, 999), 1650);
  assert.equal(tabTotal('vendors', overview, 999), 1150);
  assert.equal(tabTotal('contractors', overview, 999), 500);
  assert.equal(tabTotal('paid', overview, 999), 999);
  assert.equal(tabTotal('paid', null, undefined), null);
  assert.equal(tabTotal('vendors', null, 1), null);
  assert.equal(overview.vendors.due + overview.contractors.due, overview.owe);
});

test('methods have names; an unknown one is shown as it came', () => {
  assert.equal(methodLabel('upi'), 'UPI');
  assert.equal(methodLabel('bank'), 'Bank transfer');
  assert.equal(methodLabel('cash'), 'Cash');
  assert.equal(methodLabel('crypto'), 'crypto');
  assert.equal(methodLabel(undefined), 'Not recorded');
  assert.ok(METHODS.length >= 5);
});

test('only an owner or admin can reverse a payment that stands', () => {
  assert.equal(canReverse({ reversed: false, isReversal: false }, true), true);
  assert.equal(canReverse({ reversed: false, isReversal: false }, false), false);
  assert.equal(canReverse({ reversed: true, isReversal: false }, true), false);
  assert.equal(canReverse({ reversed: false, isReversal: true }, true), false);
});

test('a new page is added to the list, and a repeated row is not shown twice', () => {
  const merged = appendPage({ items: [{ id: 'a' }, { id: 'b' }], page: 1, limit: 2, total: 3, hasMore: true }, { items: [{ id: 'b' }, { id: 'c' }], page: 2, limit: 2, total: 3, hasMore: false });
  assert.deepEqual(merged.items.map((i) => i.id), ['a', 'b', 'c']);
  assert.equal(merged.hasMore, false);
  assert.equal(merged.page, 2);
  assert.deepEqual(appendPage(null, { items: [{ id: 'x' }], page: 1, limit: 20, total: 1, hasMore: false }).items, [{ id: 'x' }]);
});

test('a payment line says who, how and when; a reversal says so', () => {
  const p = { payee: { name: 'Shree Traders' }, amount: 1000000, method: 'upi', date: '2026-12-02T08:00:00.000Z', reversed: false, isReversal: false };
  assert.equal(paymentLine(p), 'UPI · 2 Dec');
  assert.equal(paymentLine({ ...p, reversed: true }), 'UPI · 2 Dec · Reversed');
  assert.equal(paymentLine({ ...p, isReversal: true }), 'UPI · 2 Dec · Reversal');
  assert.equal(allocationLine({ billNo: 'B-12', kind: 'material', billDate: '2026-12-01T00:00:00.000Z', amount: 500000 }), 'Material bill B-12 · 1 Dec · ₹5,000');
  assert.equal(allocationLine({ kind: 'work', amount: 100 }), 'Work bill · ₹1');
  assert.equal(paidByLine({ paidByName: 'Pool' }), 'Paid from the pool');
  assert.equal(paidByLine({ paidByName: 'Asha' }), 'Paid by Asha');
  assert.equal(paidByLine({}), null);
});

test('a reversal needs a reason and carries a request id', () => {
  assert.deepEqual(reverseBody('c1', '  Paid twice ', 'req-1'), { clientId: 'c1', reason: 'Paid twice', requestId: 'req-1' });
  assert.equal(reverseBody('c1', '   ', 'req-1'), null);
  const a = newRequestId('reverse');
  const b = newRequestId('reverse');
  assert.notEqual(a, b);
  assert.match(a, /^reverse-/);
});

test('an export has a title, a header and one row each, with a total', () => {
  const rows = exportRowsOf('paid', [
    { payee: { name: 'Shree Traders', type: 'vendor' }, amount: 1000000, method: 'upi', date: '2026-12-02T08:00:00.000Z', reference: 'UTR1', note: '', reversed: false, isReversal: false, allocations: [] },
    { payee: { name: 'Patil', type: 'vendor' }, amount: 500000, method: 'cash', date: '2026-12-01T08:00:00.000Z', reversed: true, isReversal: false, allocations: [] },
  ]);
  assert.deepEqual(rows.header, ['Date', 'Paid to', 'Method', 'Reference', 'Amount (₹)', 'Note']);
  assert.equal(rows.rows.length, 2);
  assert.deepEqual(rows.rows[0], ['2 Dec 2026', 'Shree Traders', 'UPI', 'UTR1', 10000, '']);
  assert.equal(rows.rows[1][5], 'Reversed');
  assert.equal(rows.total, 10000); // a reversed payment is not counted
  const owed = exportRowsOf('vendors', [payee('Shree', 1000000, { overdue: 500000, balance: { billed: 1500000, paid: 500000, due: 1000000, advance: 0, awaitingApproval: 0 } })]);
  assert.deepEqual(owed.header, ['Name', 'Billed (₹)', 'Paid (₹)', 'Due (₹)', 'Overdue (₹)']);
  assert.deepEqual(owed.rows[0], ['Shree', 15000, 5000, 10000, 5000]);
  assert.equal(owed.total, 10000);
});

test('promised dates: open ones only, by site and type, the earliest first', () => {
  const row = (o) => ({ _id: '1', entityType: 'material', projectId: 'p1', amountDue: 100, commitmentDate: '2026-12-20', status: 'pending', ...o });
  const rows = [
    row({ _id: 'later', commitmentDate: '2026-12-30' }),
    row({ _id: 'first', status: 'overdue', commitmentDate: '2026-12-01' }),
    row({ _id: 'closed', status: 'resolved' }),
    row({ _id: 'nothing', amountDue: 0 }),
    row({ _id: 'contract', entityType: 'contractor', projectId: 'p2' }),
  ];
  const ids = (f) => openPromises(rows, f).map((r) => r._id);
  assert.deepEqual(ids(), ['first', 'contract', 'later']);
  assert.deepEqual(ids({ projectId: 'p2' }), ['contract']);
  assert.deepEqual(ids({ type: 'material' }), ['first', 'later']);
});

test('how late or how soon a promised date is', () => {
  const now = new Date(2026, 11, 24, 18, 0);
  const at = (day) => promiseTiming(new Date(2026, 11, day, 5, 30).toISOString(), now);
  assert.deepEqual(at(21), { tone: 'late', text: '3 days late' });
  assert.deepEqual(at(23), { tone: 'late', text: '1 day late' });
  assert.deepEqual(at(24), { tone: 'soon', text: 'Due today' });
  assert.deepEqual(at(25), { tone: 'soon', text: 'Due tomorrow' });
  assert.deepEqual(at(27), { tone: 'soon', text: 'Due in 3 days' });
  assert.deepEqual(at(28), { tone: 'later', text: 'Due in 4 days' });
});
