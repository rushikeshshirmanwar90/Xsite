import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  closesBySettlement, contractFigures, contractsToGive, hasWorkRates, shareText, validateAdvance, amountPaise, billLines, billTotal, editorTotal, editorBody, validateEditor, billBody, percentLabel, COMMON_WORKS, rememberRate, rateSuggestion,
} from './contractWork.ts';

const works = [
  { id: 'w1', name: 'Slab', unit: 'sqft', rate: 18000, qty: 5000, billedQty: 0 },
  { id: 'w2', name: 'Plaster', unit: 'sqft', rate: 3500, qty: 12000, billedQty: 0 },
  { id: 'w3', name: 'Tiles', unit: 'sqft', rate: 4500, qty: 4000, billedQty: 0 },
];

test('amount = rate x qty in paise, rounded', () => {
  assert.equal(amountPaise(18000, 1500), 27_000_000);
  assert.equal(amountPaise(3333, 0.33), 1100);
  assert.equal(amountPaise(18000, 1250.5), 22_509_000);
});

test('the editor works out each line and the total in paise from rupee text', () => {
  const rows = [
    { name: 'Slab', unit: 'sqft', qtyText: '5,000', rateText: '180' },
    { name: 'Plaster', unit: 'sqft', qtyText: '12000', rateText: '35' },
    { name: 'Staircase', unit: 'fixed', qtyText: '', rateText: '40,000' },
  ];
  assert.equal(editorTotal(rows), 90_000_000 + 42_000_000 + 4_000_000);
  assert.deepEqual(editorBody(rows), [
    { name: 'Slab', unit: 'sqft', rate: 18000, qty: 5000 },
    { name: 'Plaster', unit: 'sqft', rate: 3500, qty: 12000 },
    { name: 'Staircase', unit: 'fixed', amount: 4_000_000 },
  ]);
});

test('the editor refuses a missing name, a quantity with 3 decimals, a duplicate and an empty list', () => {
  assert.equal(validateEditor([]), 'Add at least one work');
  assert.equal(validateEditor([{ name: '', unit: 'sqft', qtyText: '1', rateText: '1' }]), 'Give each work a name');
  assert.match(validateEditor([{ name: 'A', unit: 'sqft', qtyText: '1.234', rateText: '1' }]), /2 decimals/);
  assert.match(validateEditor([{ name: 'A', unit: 'sqft', qtyText: '0', rateText: '1' }]), /quantity/);
  assert.match(validateEditor([{ name: 'A', unit: 'sqft', qtyText: '1', rateText: '' }]), /rate/);
  assert.match(validateEditor([{ name: 'A', unit: 'sqft', qtyText: '1', rateText: '1' }, { name: ' a ', unit: 'sqft', qtyText: '1', rateText: '1' }]), /twice/);
  assert.equal(validateEditor([{ name: 'A', unit: 'sqft', qtyText: '1', rateText: '1.5' }]), null);
});

test('a bill is entered as money; the quantity is worked out from the rate', () => {
  const lines = billLines(works.map((w, i) => (i === 0 ? { ...w, billedQty: 1000, billedAmount: 18_000_000 } : w)), { w1: '2,70,000', w2: '70000', w3: '' });
  assert.deepEqual(lines.map((l) => [l.id, l.qty, l.amount, l.before, l.left]), [
    ['w1', 1500, 27_000_000, 18_000_000, 45_000_000],
    ['w2', 2000, 7_000_000, 0, 35_000_000],
  ]);
  assert.equal(billTotal(lines), 34_000_000);
  assert.equal(billLines(works, { w1: '900180' })[0].over, true);
  assert.equal(billLines(works, { w1: '900000' })[0].over, false);
  assert.deepEqual(billLines(works, { w1: '1000' }).map((l) => [l.qty, l.amount]), [[5.56, 100_000]]);
});

test('the bill body sends the amount of each work', () => {
  const all = [...works, { id: 'w4', name: 'Stairs', unit: 'fixed', rate: 0, qty: 1, billedQty: 0, amount: 4_000_000 }];
  const body = billBody(all, { w1: '2,70,000', w4: '10,000' }, { note: ' Ground floor ', date: '2026-12-10', photos: ['u1'], requestId: 'r1' });
  assert.deepEqual(body, {
    items: [{ workItemId: 'w1', amount: 27_000_000 }, { workItemId: 'w4', amount: 1_000_000 }],
    billDate: '2026-12-10', note: 'Ground floor', photos: ['u1'], requestId: 'r1',
  });
  assert.equal(billBody(works, {}, { requestId: 'r' }), null);
});

test('progress label', () => {
  assert.equal(percentLabel(1500, 5000), '30%');
  assert.equal(percentLabel(0, 0), '0%');
  assert.equal(percentLabel(6000, 5000), '100%');
});

test('common works and the last rate for each work are remembered', () => {
  assert.deepEqual(COMMON_WORKS.slice(0, 3), ['Slab', 'Brickwork', 'Plaster']);
  const memory = rememberRate({}, 'Slab', 'sqft', 180);
  assert.equal(rateSuggestion(memory, ' slab ', 'sqft'), 180);
  assert.equal(rateSuggestion(memory, 'Slab', 'rft'), null);
  assert.equal(rateSuggestion(memory, 'Tiles', 'sqft'), null);
});

test('the advance: optional, never above the contract, with how and when it was paid', () => {
  const ok = { amountText: '50,000', method: 'cash', dateText: '2026-12-01', missingPaidBy: false };
  const check = (change, contract = 50_000_000) => validateAdvance({ ...ok, ...change }, contract, '2026-12-24');
  assert.deepEqual(check({}), {});
  assert.deepEqual(check({ amountText: '', method: null, dateText: 'x', missingPaidBy: true }), {});
  assert.deepEqual(check({ amountText: '0', method: null }), {});
  assert.deepEqual(check({}, 5_000_000), {}); // the whole contract
  assert.match(check({}, 4_999_999).advance, /more than the contract/);
  assert.ok(check({ amountText: '1.234' }).advance);
  assert.ok(check({ method: null }).method);
  assert.match(check({ dateText: '2026-12-25' }).date, /future/);
  assert.ok(check({ dateText: '2026-02-31' }).date);
  assert.ok(check({ dateText: '' }).date);
  assert.ok(check({ missingPaidBy: true }).paidBy);
});

test('a share of the contract is whole rupees', () => {
  assert.equal(shareText(50_000_000, 10), '50000');
  assert.equal(shareText(33_333, 25), '83');
});

test('figures of a contract: the advance is part of what was given, and the bill stays due', () => {
  const summary = { contract: 50_000_000, paid: 5_000_000, dueNow: 4_000_000, waitingApproval: 0, advanceGiven: 5_000_000, balance: 45_000_000 };
  assert.deepEqual(contractFigures({ summary }), { contract: 50_000_000, given: 5_000_000, advance: 5_000_000, due: 4_000_000, balance: 45_000_000, waiting: 0 });
  // no works, or an older server
  assert.deepEqual(
    contractFigures({ totalAmount: 1000, usedAmount: 700, totalPaid: 300, payments: [{ amount: 200, paymentType: 'advance' }, { amount: 100, paymentType: 'weekly' }] }),
    { contract: 100_000, given: 30_000, advance: 20_000, due: 40_000, balance: 70_000, waiting: 0 },
  );
});

test('a completed contract has nothing left to give', () => {
  assert.equal(contractFigures({ status: 'completed', totalAmount: 1000, totalPaid: 300 }).balance, 0);
  assert.equal(contractFigures({ status: 'completed', summary: { contract: 100, paid: 40, dueNow: 0, waitingApproval: 0, balance: 60 } }).balance, 0);
});

test('a contract with rates or work bills is closed by the final settlement', () => {
  const fixed = { workItems: [{ unit: 'fixed' }] };
  assert.equal(closesBySettlement(fixed), false);
  assert.equal(closesBySettlement({ ...fixed, summary: { approved: 0, waitingApproval: 0 } }), false);
  assert.equal(closesBySettlement({ ...fixed, summary: { approved: 4_000_000, waitingApproval: 0 } }), true);
  assert.equal(closesBySettlement({ ...fixed, summary: { approved: 0, waitingApproval: 100 } }), true);
  assert.equal(closesBySettlement({ workItems: [{ unit: 'sqft' }] }), true);
});

test('only works priced one by one count as rates', () => {
  assert.equal(hasWorkRates({ workItems: [{ unit: 'fixed' }] }), false);
  assert.equal(hasWorkRates({ workItems: [{ unit: 'fixed' }, { unit: 'fixed', isActive: false }] }), false);
  assert.equal(hasWorkRates({ workItems: [{ unit: 'sqft' }] }), true);
  assert.equal(hasWorkRates(null), false);
});

test('contracts with money still to give: by site, biggest first, never a hidden or finished one', () => {
  const rows = [
    { _id: 'small', projectId: 'p1', contractType: 'Tiles', totalAmount: 100, totalPaid: 40, staffId: { firstName: 'Asha', lastName: 'Rao' } },
    { _id: 'big', projectId: 'p2', totalAmount: 900, totalPaid: 0, staffId: null },
    { _id: 'paid', projectId: 'p1', totalAmount: 100, totalPaid: 100 },
    { _id: 'done', projectId: 'p1', totalAmount: 100, totalPaid: 0, status: 'completed' },
    { _id: 'hidden', projectId: 'p1', amountsHidden: true },
  ];
  assert.deepEqual(contractsToGive(rows).map((c) => c.id), ['big', 'small']);
  const [one] = contractsToGive(rows, 'p1');
  assert.deepEqual([one.id, one.name, one.work, one.figures.balance], ['small', 'Asha Rao', 'Tiles', 6000]);
});
