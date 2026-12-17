// Run: npm test (node --test utils/*.test.mjs)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRupees, settlePreview, validateSheet, keepRequestId, materialPaymentBody, shopPaymentBody, contractorPaymentBody, todayYmd, ymdToDate } from './recordPayment.ts';

const bill = (id, due, date, label = id) => ({ id, label, due, date });

test('rupees typed as text become whole paise, or nothing', () => {
  assert.equal(parseRupees('1,500'), 150000);
  assert.equal(parseRupees('12.5'), 1250);
  assert.equal(parseRupees('0.07'), 7);
  assert.equal(parseRupees(' 20 '), 2000);
  assert.equal(parseRupees('1.234'), null); // part of a paisa
  assert.equal(parseRupees('abc'), null);
  assert.equal(parseRupees(''), null);
  assert.equal(parseRupees('-5'), null);
  assert.equal(parseRupees('0'), 0);
});

test('the money settles the oldest bill first, each up to its due', () => {
  const bills = [bill('b2', 3000, '2026-12-05'), bill('b1', 2000, '2026-12-01'), bill('b3', 9000, '2026-12-09')];
  const p = settlePreview(bills, 4000);
  assert.deepEqual(p.rows.map((r) => [r.id, r.amount, r.fully]), [['b1', 2000, true], ['b2', 2000, false]]);
  assert.equal(p.left, 0);
  assert.equal(p.remaining, 1000 + 9000);
  const over = settlePreview(bills, 20000);
  assert.equal(over.rows.length, 3);
  assert.equal(over.left, 6000); // more than is due
  assert.deepEqual(settlePreview([], 100), { rows: [], left: 100, remaining: 0 });
  assert.equal(settlePreview(bills, 0).rows.length, 0);
});

test('bills with no date go last, in the order given', () => {
  const p = settlePreview([bill('x', 100, null), bill('y', 100, '2026-01-01')], 150);
  assert.deepEqual(p.rows.map((r) => r.id), ['y', 'x']);
});

const ok = { amountText: '1000', duePaise: 500000, method: 'upi', dateText: '2026-12-10', needsPaidBy: false, paidBy: null, today: '2026-12-18' };

test('a good sheet gives the paise to send', () => {
  const v = validateSheet(ok);
  assert.equal(v.ok, true);
  assert.equal(v.amountPaise, 100000);
});

test('each mistake names its field', () => {
  assert.equal(validateSheet({ ...ok, amountText: '' }).errors.amount, 'Enter the amount you paid');
  assert.equal(validateSheet({ ...ok, amountText: '0' }).errors.amount, 'Enter the amount you paid');
  assert.match(validateSheet({ ...ok, amountText: '5001' }).errors.amount, /You owe ₹5,000/);
  assert.equal(validateSheet({ ...ok, method: null }).errors.method, 'Choose how you paid');
  assert.equal(validateSheet({ ...ok, dateText: '2026-12-19' }).errors.date, 'The date can\'t be in the future');
  assert.equal(validateSheet({ ...ok, dateText: 'yesterday' }).errors.date, 'Enter the date as day-month-year');
  assert.equal(validateSheet({ ...ok, needsPaidBy: true }).errors.paidBy, 'Choose who paid this');
  assert.equal(validateSheet({ ...ok, needsPaidBy: true, paidBy: { type: 'pool' } }).ok, true);
  assert.equal(validateSheet({ ...ok, amountText: '5000' }).ok, true); // exactly the due
});

test('an advance may pass the due; the next promise date is asked only while something stays due', () => {
  assert.equal(validateSheet({ ...ok, amountText: '6000', allowAboveDue: true }).ok, true);
  assert.equal(validateSheet({ ...ok, amountText: '6000' }).ok, false);
  const ask = { ...ok, amountText: '1000', askNextDate: true, today: '2026-12-18' };
  assert.equal(validateSheet({ ...ask, nextDateText: '' }).errors.nextDate, 'Set when the rest will be paid');
  assert.equal(validateSheet({ ...ask, nextDateText: '2026-12-01' }).errors.nextDate, "The date can't be in the past");
  assert.equal(validateSheet({ ...ask, nextDateText: '2026-12-30' }).ok, true);
  assert.equal(validateSheet({ ...ask, amountText: '5000', nextDateText: '' }).ok, true); // nothing left due
  assert.equal(validateSheet({ ...ok, nextDateText: '' }).ok, true); // not asked here
});

test('the same request id is kept when the answer is unknown, and renewed when nothing was saved', () => {
  assert.equal(keepRequestId(undefined), true); // no answer
  assert.equal(keepRequestId(500), true);
  assert.equal(keepRequestId(409), true); // busy: retry with the same one
  assert.equal(keepRequestId(400), false);
  assert.equal(keepRequestId(403), false);
  assert.equal(keepRequestId(422), false);
});

test('each place gets the body its route understands', () => {
  const input = { amountPaise: 150050, method: 'cash', date: '2026-12-10', reference: ' R1 ', note: ' n ', paidBy: { type: 'pool' }, requestId: 'req-1' };
  assert.deepEqual(materialPaymentBody('c1', 'p1', ['b1', 'b2'], input, true), {
    clientId: 'c1', projectId: 'p1', materialIds: ['b1', 'b2'], amountPaid: 1500.5, method: 'cash', paymentDate: '2026-12-10', reference: 'R1', note: 'n', paidBy: { type: 'pool' }, requestId: 'req-1',
  });
  assert.equal(materialPaymentBody('c1', 'p1', ['b1'], input, false).paidBy, undefined); // not a partnership site
  assert.deepEqual(shopPaymentBody(input, 'o1'), { amount: 1500.5, method: 'cash', note: 'R1. n', orderId: 'o1', requestId: 'req-1' });
  assert.equal(shopPaymentBody({ ...input, reference: '', note: '' }).note, undefined);
  assert.deepEqual(contractorPaymentBody('k1', input, 'weekly'), {
    contractorId: 'k1', action: 'add_payment', amount: 1500.5, paymentType: 'weekly', notes: 'Cash. R1. n', paymentDate: '2026-12-10', requestId: 'req-1',
  });
  assert.equal(contractorPaymentBody('k1', { ...input, nextPromiseDate: '2026-12-30' }, 'weekly').commitmentDate, '2026-12-30');
});

test('dates', () => {
  assert.equal(todayYmd(new Date(2026, 0, 5)), '2026-01-05');
  assert.equal(ymdToDate('2026-12-10').getFullYear(), 2026);
});
