import assert from 'node:assert/strict';
import { test } from 'node:test';
import { costLines, costsInSections, costsNotIn, costsOfContract, costTotal } from './workBillCosts.ts';

const bill = (over) => ({ _id: 'b', contractId: 'c1', type: 'Ravi K', category: 'Civil', works: 'Slab', totalCost: 18000, sectionId: null, date: '2026-12-01', ...over });
const costs = [bill({ _id: '1', sectionId: 'a' }), bill({ _id: '2', sectionId: 'b', totalCost: 0.1 }), bill({ _id: '3', totalCost: 0.2, contractId: 'c2' })];
const ids = (list) => list.map((c) => c._id);

test('a section takes its own bills; whole-project bills only when asked', () => {
  assert.deepEqual(ids(costsInSections(costs, ['a'], false)), ['1']);
  assert.deepEqual(ids(costsInSections(costs, ['a'], true)), ['1', '3']);
});

test('the rest is what no listed section took, so nothing is lost or counted twice', () => {
  assert.deepEqual(ids(costsNotIn(costs, ['a'])), ['2', '3']);
  assert.equal(costTotal(costsInSections(costs, ['a'], false)) + costTotal(costsNotIn(costs, ['a'])), costTotal(costs));
});

test('totals add up without rounding noise; a contract has its own bills; each bill reads as one line', () => {
  assert.equal(costTotal([costs[1], costs[2]]), 0.3);
  assert.deepEqual(ids(costsOfContract(costs, 'c2')), ['3']);
  assert.equal(costLines([costs[0]]), 'Ravi K (Slab): ₹18,000');
});
