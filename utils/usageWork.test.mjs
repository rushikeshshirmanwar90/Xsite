import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanOther, sameChoice, toggleChoice, workInput, suggestOther, usagesWithWork, usedForRows, OTHER_MAX } from './usageWork.ts';

const plaster = { contractId: 'c1', workItemId: 'w1', name: 'Plaster', contractorName: 'Ramesh K' };
const tiles = { contractId: 'c2', workItemId: 'w2', name: 'Tiles', contractorName: 'Suresh P' };

test('typed work is trimmed, single-spaced and at most 60 letters', () => {
  assert.equal(cleanOther('  Wall   putty  '), 'Wall putty');
  assert.equal(cleanOther('x'.repeat(80)).length, OTHER_MAX);
});

test('tapping a selected work again clears it', () => {
  assert.equal(toggleChoice(null, plaster), plaster);
  assert.equal(toggleChoice(plaster, plaster), null);
  assert.equal(toggleChoice(plaster, tiles), tiles);
  assert.ok(sameChoice({ contractId: 'c1' }, { contractId: 'c1' }));
  assert.ok(!sameChoice({ contractId: 'c1', workItemId: 'a' }, { contractId: 'c1', workItemId: 'b' }));
});

test('what the app sends: ids for a contract work, a name for other work, nothing for none', () => {
  assert.deepEqual(workInput({ kind: 'contract', choice: plaster }), { type: 'contract', contractId: 'c1', workItemId: 'w1' });
  assert.deepEqual(workInput({ kind: 'other', name: '  Plumbing ' }), { type: 'other', name: 'Plumbing' });
  assert.equal(workInput({ kind: 'other', name: '   ' }), undefined);
  assert.equal(workInput(null), undefined);
  assert.equal(workInput(undefined), undefined);
});

test('earlier typed works are suggested once, whatever the case', () => {
  const past = ['Plaster', 'plaster ', 'Plumbing', 'Tiles'];
  assert.deepEqual(suggestOther(past, ''), ['Plaster', 'Plumbing', 'Tiles']);
  assert.deepEqual(suggestOther(past, 'pl'), ['Plaster', 'Plumbing']);
  assert.deepEqual(suggestOther(past, 'plaster'), []);
});

test('one work for all, or a different work for each material', () => {
  const usages = [{ materialId: 'm1', quantity: 5 }, { materialId: 'm2', quantity: 2 }];
  const all = usagesWithWork(usages, { mode: 'all', all: { kind: 'contract', choice: plaster }, each: {} });
  assert.deepEqual(all.map((u) => u.work?.workItemId), ['w1', 'w1']);
  const each = usagesWithWork(usages, { mode: 'each', all: null, each: { m1: { kind: 'contract', choice: tiles }, m2: null } });
  assert.equal(each[0].work.workItemId, 'w2');
  assert.equal('work' in each[1], false);
  const none = usagesWithWork(usages, { mode: 'all', all: null, each: {} });
  assert.deepEqual(none, usages);
});

test('"Used for" groups the usage by work, with "Not selected" for the rest', () => {
  const rows = usedForRows([
    { qnt: 40, unit: 'bags', work: { name: 'Plaster' } },
    { qnt: 12, unit: 'bags', work: { name: 'plaster ' } },
    { qnt: 12, unit: 'bags', work: { name: 'Tiles' } },
    { qnt: 8, unit: 'bags' },
  ]);
  assert.deepEqual(rows, [
    { label: 'Plaster', qty: 52, unit: 'bags' },
    { label: 'Tiles', qty: 12, unit: 'bags' },
    { label: 'Not selected', qty: 8, unit: 'bags' },
  ]);
});

test('sectionAliases: every id the building is known by, once each', async () => {
  const { sectionAliases } = await import('./usageWork.ts');
  assert.deepEqual(
    sectionAliases('a', [{ mainSectionDetails: { sectionId: 'b' } }, { sectionId: 'a' }, { sectionId: 'c' }, {}]),
    ['a', 'b', 'c'],
  );
  assert.deepEqual(sectionAliases('', []), []);
});

test('usagesWithWork: per material falls back to the work chosen for all, unless cleared', async () => {
  const { usagesWithWork } = await import('./usageWork.ts');
  const other = (name) => ({ kind: 'other', name });
  const out = usagesWithWork(
    [{ materialId: 'm1' }, { materialId: 'm2' }, { materialId: 'm3' }],
    { mode: 'each', all: other('Plaster'), each: { m2: other('Tiles'), m3: null } },
  );
  assert.deepEqual(out.map((u) => u.work?.name), ['Plaster', 'Tiles', undefined]);
});
