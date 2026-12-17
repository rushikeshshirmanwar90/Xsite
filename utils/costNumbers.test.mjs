import test from 'node:test';
import assert from 'node:assert/strict';
import { contractorFigures, equipmentFigures, sumFigures, workUsage, contractorWorks } from './costNumbers.ts';

const rated = { totalAmount: 1500000, usedAmount: 0, totalPaid: 250000, summary: { approved: 34_000_000, paid: 25_000_000, dueNow: 7_300_000, held: 1_700_000, discount: 0 } };

test('a contract with works costs what was approved, in rupees: not the logged work, not the contract', () => {
  assert.deepEqual(contractorFigures(rated), { cost: 340000, paid: 250000, due: 73000 });
});

test('a paid contractor who logged nothing no longer costs 0 (old contract with no works)', () => {
  assert.deepEqual(contractorFigures({ totalAmount: 100000, usedAmount: 0, totalPaid: 40000 }), { cost: 40000, paid: 40000, due: 0 });
  assert.deepEqual(contractorFigures({ totalAmount: 100000, usedAmount: 60000, totalPaid: 40000 }), { cost: 60000, paid: 40000, due: 20000 });
});

test('equipment and other costs are paid on the day entered', () => {
  assert.deepEqual(equipmentFigures(5000), { cost: 5000, paid: 5000, due: 0 });
});

test('a category adds its rows', () => {
  assert.deepEqual(sumFigures([{ cost: 10, paid: 4, due: 6 }, { cost: 5, paid: 5, due: 0 }]), { cost: 15, paid: 9, due: 6 });
  assert.deepEqual(sumFigures([]), { cost: 0, paid: 0, due: 0 });
});

test('a contract\'s works: planned, done, rate and amount in rupees; dropped works are left out', () => {
  const works = contractorWorks({ workItems: [
    { name: 'Slab', unit: 'sqft', rate: 18000, qty: 5000, amount: 90_000_000, billedQty: 1400, isActive: true },
    { name: 'Gone', unit: 'sqft', rate: 100, qty: 1, amount: 100, billedQty: 0, isActive: false },
    { name: 'Fix', unit: 'fixed', rate: 0, qty: 1, amount: 5_000_000, billedQty: 2_000_000, isActive: true },
  ] });
  assert.deepEqual(works, [
    { name: 'Slab', unit: 'sqft', planned: 5000, done: 1400, rate: 180, amount: 900000 },
    { name: 'Fix', unit: 'fixed', planned: 0, done: 0, rate: 0, amount: 50000 },
  ]);
});

test('material used per work, with "Not selected" last, whatever the case of the name', () => {
  const rows = workUsage([
    { name: 'Cement', unit: 'bags', qnt: 40, cost: 14000, work: { name: 'Plaster' } },
    { name: 'Cement', unit: 'bags', qnt: 10, cost: 3500, work: { name: 'plaster ' } },
    { name: 'Sand', unit: 'tons', qnt: 2, cost: 2000 },
    { name: 'Cement', unit: 'bags', qnt: 8, cost: 2800 },
  ]);
  assert.deepEqual(rows, [
    { work: 'Plaster', material: 'Cement', unit: 'bags', qty: 50, cost: 17500 },
    { work: 'Not selected', material: 'Cement', unit: 'bags', qty: 8, cost: 2800 },
    { work: 'Not selected', material: 'Sand', unit: 'tons', qty: 2, cost: 2000 },
  ]);
});
