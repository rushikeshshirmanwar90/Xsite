import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isUnskilled, skillCounts } from './attendance.ts';

const e = (count, skillLevel, type = 'Mason (Raj Mistri)') => ({ count, skillLevel, type });

test('counts workers by the saved skill level, whatever the type is called', () => {
  assert.deepEqual(skillCounts([e(4, 'skilled'), e(6, 'unskilled'), e(2, 'skilled', 'Electrician Helper'), e(1, 'unskilled', 'Polish Worker')]), { skilled: 6, unskilled: 7 });
});

test('older entries without a skill level go by their type name', () => {
  for (const type of ['Helper / Unskilled Labour', 'Electrician Helper', 'Concrete Labour', 'Paver Block Labour']) assert.equal(isUnskilled(e(1, 'na', type)), true, type);
  for (const type of ['Mason (Raj Mistri)', 'Electrician', 'Shuttering Carpenter', 'Site Engineer']) assert.equal(isUnskilled(e(1, undefined, type)), false, type);
});

test('half days add up without rounding noise, and no entries count as none', () => {
  assert.deepEqual(skillCounts([e(0.1, 'skilled'), e(0.2, 'skilled')]), { skilled: 0.3, unskilled: 0 });
  assert.deepEqual(skillCounts([]), { skilled: 0, unskilled: 0 });
});
