// Run: npm test (node --test utils/*.test.mjs)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vendorsToShow, payTargetOf, rupeesText, vendorLine, allPurchases, purchasesParams, hasAmounts } from './materialPurchases.ts';

const v = (name, amount, extra = {}) => ({ name, qty: 10, avgRate: 100, amount, paid: 0, due: amount, lastBoughtAt: '2026-12-02', payBy: null, batchIds: ['b-' + name], purchases: [], ...extra });

test('paise show as rupees, never ₹NaN or ₹0 for unknown', () => {
  assert.equal(rupeesText(3500000), '₹35,000');
  assert.equal(rupeesText(0), '₹0');
  assert.equal(rupeesText(null), null);
  assert.equal(rupeesText(undefined), null);
  assert.equal(rupeesText(1250), '₹12.50');
});

test('the biggest vendors first; 3 shown, then "Show all"', () => {
  const list = [v('A', 100), v('B', 400), v('C', 300), v('D', 200)];
  assert.deepEqual(vendorsToShow(list, false).shown.map((x) => x.name), ['B', 'C', 'D']);
  assert.equal(vendorsToShow(list, false).hidden, 1);
  assert.equal(vendorsToShow(list, true).shown.length, 4);
  assert.equal(vendorsToShow(list.slice(0, 3), false).hidden, 0);
  // "Vendor not recorded" stays last, whatever its amount
  const withUnknown = [v('Vendor not recorded', 900, { notRecorded: true }), v('A', 100)];
  assert.deepEqual(vendorsToShow(withUnknown, true).shown.map((x) => x.name), ['A', 'Vendor not recorded']);
});

test('names-only answers sort by quantity', () => {
  const list = [{ name: 'A', qty: 5, purchases: [] }, { name: 'B', qty: 50, purchases: [] }];
  assert.deepEqual(vendorsToShow(list, true).shown.map((x) => x.name), ['B', 'A']);
});

test('the answer says whether amounts are there', () => {
  assert.equal(hasAmounts({ amountsHidden: false, vendors: [v('A', 1)] }), true);
  assert.equal(hasAmounts({ amountsHidden: true, vendors: [{ name: 'A', qty: 1 }] }), false);
  assert.equal(hasAmounts({ vendors: [{ name: 'A', qty: 1 }] }), false);
  assert.equal(hasAmounts(null), false);
});

test('Pay only for a vendor with money due and batches to pay', () => {
  assert.deepEqual(payTargetOf(v('Shree', 3500000, { paid: 2000000, due: 1500000, batchIds: ['x', 'y'] })), { name: 'Shree', batchIds: ['x', 'y'], dueRupees: 15000 });
  assert.equal(payTargetOf(v('Patil', 1800000, { paid: 1800000, due: 0 })), null);
  assert.equal(payTargetOf(v('Unknown', 100, { paid: null, due: null })), null);
  assert.equal(payTargetOf(v('Row', 100, { batchIds: [] })), null);
  assert.equal(payTargetOf(v('Old', 100, { batchIds: undefined })), null);
  assert.equal(payTargetOf({ name: 'A', qty: 3 }), null);
});

test('one line for the vendor: Paid, Due, or nothing when unknown', () => {
  assert.equal(vendorLine(v('A', 100, { paid: 100, due: 0 })), 'Paid');
  assert.equal(vendorLine(v('A', 3500000, { paid: 2000000, due: 1500000 })), 'Due ₹15,000');
  assert.equal(vendorLine(v('A', 100, { paid: null, due: null })), 'Payment not recorded');
});

test('all purchases: newest first, with the vendor filter', () => {
  const list = [
    v('A', 1, { purchases: [{ date: '2026-12-02', qty: 1, rate: 1, amount: 1, photos: [] }] }),
    v('B', 1, { purchases: [{ date: '2026-12-09', qty: 2, rate: 1, amount: 1, photos: ['u'] }] }),
  ];
  assert.deepEqual(allPurchases(list, null).map((p) => p.vendor), ['B', 'A']);
  assert.deepEqual(allPurchases(list, 'A').map((p) => p.vendor), ['A']);
  assert.equal(allPurchases(null, null).length, 0);
});

test('screen parameters: specs travel as JSON, arrays are taken as their first value', () => {
  assert.deepEqual(purchasesParams({ projectId: 'p', name: 'Cement', unit: 'bags', specs: '{"grade":"OPC 53"}' }), { projectId: 'p', name: 'Cement', unit: 'bags', specs: { grade: 'OPC 53' }, vendor: null });
  assert.deepEqual(purchasesParams({ projectId: ['p'], name: ['Cement'], unit: ['bags'], specs: 'not json', vendor: ['Shree'] }), { projectId: 'p', name: 'Cement', unit: 'bags', specs: {}, vendor: 'Shree' });
});
