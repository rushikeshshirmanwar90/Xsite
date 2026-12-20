import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isCountOnly, showsAmount } from './countOnly.ts';

const works = { contractType: 'Electrical Works', workItems: [{ name: 'Wiring' }] };
const old = { contractType: 'Plumbing & Sanitary Works', workItems: [] };
const custom = { contractType: 'Civil Work', workItems: [{ name: 'Slab' }] };

test('a contract with works logs counts only; an older one, or no contract, keeps amounts', () => {
  assert.equal(isCountOnly('Electrical Works', [works]), true);
  assert.equal(isCountOnly('Plumbing & Sanitary Works', [old, works]), false);
  assert.equal(isCountOnly('electrical works', [old, works]), true);
  assert.equal(isCountOnly('Other Works', [custom, old]), true);
  assert.equal(isCountOnly('Electrical Works', []), false);
  assert.equal(isCountOnly('', [works]), true);
});

test('no amount is shown for a count-only entry, old or new', () => {
  assert.equal(showsAmount({ totalCost: 3200 }), true);
  assert.equal(showsAmount({ totalCost: 3200, amountHidden: true }), false);
  assert.equal(showsAmount({ totalCost: 0 }), false);
});
