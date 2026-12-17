import test from 'node:test';
import assert from 'node:assert/strict';
import { paymentsWithoutPayer } from './partnershipPayer.ts';

test('a payment from the pool or from a named partner has a payer', () => {
  const list = [
    { _id: '1', kind: 'payment', status: 'active', paidFrom: 'pool' },
    { _id: '2', kind: 'payment', status: 'active', paidFrom: 'partner', partnerId: 'p1' },
  ];
  assert.deepEqual(paymentsWithoutPayer(list), []);
});

test('a payment "from a partner" with no partner, or with no source at all, has none', () => {
  const list = [
    { _id: '1', kind: 'payment', status: 'active', paidFrom: 'partner' },
    { _id: '2', kind: 'payment', status: 'active' },
    { _id: '3', kind: 'payment', status: 'active', paidFrom: 'pool' },
  ];
  assert.deepEqual(paymentsWithoutPayer(list).map((t) => t._id), ['1', '2']);
});

test('removed entries and money put in are not payments to check', () => {
  const list = [
    { _id: '1', kind: 'payment', status: 'void', paidFrom: 'partner' },
    { _id: '2', kind: 'contribution', status: 'active', paidFrom: 'partner' },
  ];
  assert.deepEqual(paymentsWithoutPayer(list), []);
});
