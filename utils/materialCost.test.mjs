// Run: npm test (node --test utils/*.test.mjs)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  materialRate,
  materialCost,
  totalMaterialCost,
  materialBill,
  materialDue,
  groupPayment,
  hasStockLeft,
} from './materialCost.ts';

test('cost is quantity × rate', () => {
  assert.equal(materialCost({ qnt: 40, perUnitCost: 350, totalCost: 35000 }), 14000);
  assert.equal(materialCost({ qnt: 40, perUnitCost: '350', totalCost: 35000 }, 10), 3500);
});

test('totalCost is used only when there is no rate', () => {
  assert.equal(materialCost({ qnt: 10, totalCost: 5000 }), 5000);
  assert.equal(materialCost({ qnt: 10, perUnitCost: null, totalCost: 5000 }), 5000);
  // rate 0 counts as no rate
  assert.equal(materialCost({ qnt: 10, perUnitCost: 0, totalCost: 5000 }), 5000);
  assert.equal(materialRate({ perUnitCost: 0 }), null);
});

test('the old cost field is a rate', () => {
  assert.equal(materialCost({ qnt: 4, cost: 25 }), 100);
  assert.equal(materialCost({ qnt: 4, perUnitCost: 30, cost: 25 }), 120);
});

test('bad values never give NaN', () => {
  assert.equal(materialCost({}), 0);
  assert.equal(materialCost({ qnt: 'x', perUnitCost: 'y', totalCost: 'z' }), 0);
  assert.equal(totalMaterialCost([null, undefined, {}]), 0);
});

// Cement: Shree Traders 100 bags at 350 (35,000), Patil 50 at 360 (18,000) = 53,000
const shree = { qnt: 100, perUnitCost: 350, totalCost: 35000 };
const patil = { qnt: 50, perUnitCost: 360, totalCost: 18000 };

test('cement example: nothing used is 53,000', () => {
  assert.equal(totalMaterialCost([shree, patil]), 53000);
});

test('cement example: part used is still 53,000 (the old rule gave 74,000)', () => {
  // 60 bags of Shree used: the batch keeps totalCost 35,000, the usage entry is 21,000
  const stock = [{ ...shree, qnt: 40 }, patil];
  const used = [{ qnt: 60, perUnitCost: 350, totalCost: 21000 }];
  assert.equal(totalMaterialCost([...stock, ...used]), 53000);
  const oldRule = [...stock, ...used].reduce((s, m) => s + m.totalCost, 0);
  assert.equal(oldRule, 74000);
});

test('cement example: all used is 53,000, the batches at 0 add nothing', () => {
  const stock = [{ ...shree, qnt: 0 }, { ...patil, qnt: 0 }];
  const used = [
    { qnt: 100, perUnitCost: 350, totalCost: 35000 },
    { qnt: 50, perUnitCost: 360, totalCost: 18000 },
  ];
  assert.equal(totalMaterialCost([...stock, ...used]), 53000);
});

test('transfer: the cost moves with the stock', () => {
  // 30 of 100 bags moved: source keeps 70 (server lowered totalCost to 24,500, billAmount 35,000)
  const source = { qnt: 70, perUnitCost: 350, totalCost: 24500, billAmount: 35000 };
  const arrived = { qnt: 30, perUnitCost: 350, totalCost: 10500, billAmount: 0 };
  assert.equal(materialCost(source), 24500);
  assert.equal(materialCost(arrived), 10500);
});

test('due = (billAmount ?? totalCost) − amountPaid', () => {
  assert.equal(materialDue({ paymentStatus: 'partial', totalCost: 35000, amountPaid: 20000 }), 15000);
  // moved out: totalCost was lowered, the bill was not
  assert.equal(materialDue({ paymentStatus: 'unpaid', totalCost: 24500, billAmount: 35000, amountPaid: 0 }), 35000);
  // moved in: billAmount 0 means nothing is owed here
  assert.equal(materialDue({ paymentStatus: 'unpaid', totalCost: 10500, billAmount: 0, amountPaid: 0 }), 0);
  assert.equal(materialBill({ totalCost: 10500, billAmount: 0 }), 0);
});

test('due: used-up batch at 0 still owes its bill', () => {
  assert.equal(materialDue({ qnt: 0, perUnitCost: 350, totalCost: 35000, amountPaid: 0, paymentStatus: 'unpaid' }), 35000);
});

test('due: only a batch with a payment status has one, and never below 0', () => {
  assert.equal(materialDue({ totalCost: 35000, amountPaid: 0 }), 0);
  assert.equal(materialDue({ paymentStatus: 'full', totalCost: 100, amountPaid: 150 }), 0);
});

test('old server (point 8): no billAmount, no amountPaid', () => {
  assert.equal(materialDue({ paymentStatus: 'unpaid', totalCost: 5000 }), 5000);
  assert.equal(materialBill({ totalCost: 5000, billAmount: undefined }), 5000);
  assert.equal(materialBill({ totalCost: 5000, billAmount: null }), 5000);
  const g = groupPayment([{ paymentStatus: 'partial', totalCost: 5000, amountPaid: 1000 }]);
  assert.deepEqual(g, { tracked: true, bill: 5000, paid: 1000, due: 4000, status: 'partial' });
});

test('group due (point 6): each batch first, so an overpaid batch hides nothing', () => {
  const overpaid = { paymentStatus: 'full', totalCost: 10000, amountPaid: 15000 };
  const unpaid = { paymentStatus: 'unpaid', totalCost: 5000, amountPaid: 0 };
  const g = groupPayment([overpaid, unpaid]);
  assert.equal(g.due, 5000); // bill − paid on the group would say 0
  assert.equal(g.bill - g.paid, 0);
  assert.equal(g.status, 'partial');
});

test('group payment: statuses', () => {
  assert.equal(groupPayment([{ paymentStatus: 'full', totalCost: 100, amountPaid: 100 }]).status, 'full');
  assert.equal(groupPayment([{ paymentStatus: 'unpaid', totalCost: 100, amountPaid: 0 }]).status, 'unpaid');
  // batches without a payment status don't count, and none at all shows no tag
  const none = groupPayment([{ totalCost: 100 }, {}]);
  assert.equal(none.tracked, false);
  assert.equal(none.status, undefined);
  assert.equal(none.due, 0);
  assert.equal(groupPayment(undefined).tracked, false);
});

test('group payment: cement example', () => {
  const g = groupPayment([
    { qnt: 0, paymentStatus: 'partial', totalCost: 35000, amountPaid: 20000 },
    { qnt: 50, paymentStatus: 'full', totalCost: 18000, amountPaid: 18000 },
  ]);
  assert.deepEqual(g, { tracked: true, bill: 53000, paid: 38000, due: 15000, status: 'partial' });
});

test('group payment: no floating point dust', () => {
  const g = groupPayment([
    { paymentStatus: 'partial', totalCost: 0.3, amountPaid: 0.1 },
    { paymentStatus: 'partial', totalCost: 0.3, amountPaid: 0.1 },
  ]);
  assert.equal(g.due, 0.4);
});

test('stock left', () => {
  assert.equal(hasStockLeft({ quantity: 0 }), false);
  assert.equal(hasStockLeft({ qnt: 0 }), false);
  assert.equal(hasStockLeft({ quantity: 2 }), true);
  assert.equal(hasStockLeft({}), false);
});
