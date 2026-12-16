// Run: npm test (node --test utils/*.test.mjs)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serverMessage, isNoAnswer, answerWarnings, purchaseOutcome } from './serverMessage.ts';

test('server text from message or error', () => {
  assert.equal(serverMessage({ response: { status: 409, data: { success: false, message: 'Some of this stock was moved to another site' } } }, 'x'),
    'Some of this stock was moved to another site');
  assert.equal(serverMessage({ response: { status: 409, data: { success: false, error: 'Someone is recording a payment for this order. Try again in a moment.' } } }, 'x'),
    'Someone is recording a payment for this order. Try again in a moment.');
  assert.equal(serverMessage({ data: { error: 'From a success:false body' } }, 'x'), 'From a success:false body');
});

test('fallback, never axios text', () => {
  assert.equal(serverMessage({ message: 'Request failed with status code 409', response: { status: 409, data: {} } }, 'Failed to add stock'), 'Failed to add stock');
  assert.equal(serverMessage(undefined, 'Failed'), 'Failed');
  assert.equal(serverMessage({ response: { data: { message: '   ' } } }, 'Failed'), 'Failed');
});

test('no answer: timeout or lost connection', () => {
  assert.equal(isNoAnswer({ code: 'ECONNABORTED', message: 'timeout of 15000ms exceeded' }), true);
  assert.equal(isNoAnswer({ code: 'ERR_NETWORK', message: 'Network Error' }), true);
  assert.equal(isNoAnswer({ message: 'Network request failed' }), true);
  assert.equal(isNoAnswer({ response: { status: 409 }, code: 'ERR_BAD_REQUEST' }), false);
  assert.equal(isNoAnswer(undefined), false);
});

test('warnings: new server', () => {
  assert.deepEqual(answerWarnings({ success: true, data: { warnings: ['Order VND-1 no longer matches Site A’s material.', '', 3] } }),
    ['Order VND-1 no longer matches Site A’s material.']);
});

test('warnings: old server (point 8) sends none', () => {
  assert.deepEqual(answerWarnings({ success: true, message: 'Recorded payment', data: { amountPaid: 10 } }), []);
  assert.deepEqual(answerWarnings({ data: { warnings: 'not a list' } }), []);
  assert.deepEqual(answerWarnings(undefined), []);
});

test('partly saved: new server', () => {
  const out = purchaseOutcome({
    success: true,
    results: [
      { success: true, saved: true },
      { success: false, saved: false },
      { success: true, saved: true },
    ],
    savedCount: 2,
    failedCount: 1,
    message: '2 of 3 materials were saved. Add only Sand (brass) again.',
  });
  assert.deepEqual(out, { savedCount: 2, failedCount: 1, saved: [true, false, true], message: '2 of 3 materials were saved. Add only Sand (brass) again.' });
});

test('partly saved: old server (point 8) has no saved or message', () => {
  const out = purchaseOutcome({ success: true, results: [{ success: true }, { success: false, error: 'x' }] });
  assert.deepEqual(out, { savedCount: 1, failedCount: 1, saved: [true, false], message: undefined });
  assert.deepEqual(purchaseOutcome({ success: true }), { savedCount: 0, failedCount: 0, saved: [], message: undefined });
  assert.deepEqual(purchaseOutcome(null).saved, []);
});
