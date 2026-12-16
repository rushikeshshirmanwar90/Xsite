// Run: npm test (node --test utils/*.test.mjs)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadAllPages, readPage, uniqueById, IncompleteListError, MAX_PAGES } from './materialPaging.ts';

const items = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => ({ _id: `id${from + i}` }));

// A fake server: `pages` is a list of item lists; total defaults to their count
const server = (pages, { total, failOn } = {}) => {
  const calls = [];
  const all = pages.flat().length;
  const getPage = async page => {
    calls.push(page);
    if (failOn && failOn(page, calls)) throw new Error('Network Error');
    return { items: pages[page - 1] || [], hasNextPage: page < pages.length, totalItems: total === undefined ? all : total };
  };
  return { getPage, calls };
};

test('one page: loaded once, as today', async () => {
  const s = server([items(1, 3)]);
  assert.deepEqual((await loadAllPages(s.getPage)).map(i => i._id), ['id1', 'id2', 'id3']);
  assert.deepEqual(s.calls, [1]);
});

test('more pages only while the server says there are more', async () => {
  const s = server([items(1, 2), items(3, 4), items(5, 5)]);
  assert.equal((await loadAllPages(s.getPage)).length, 5);
  assert.deepEqual(s.calls, [1, 2, 3]);
});

test('a material split over two pages: all its batches are kept', async () => {
  // Cement batches on page 1 and page 2; grouping only page 1 would lose the due on page 2
  const s = server([[{ _id: 'a', name: 'Cement', due: 15000 }], [{ _id: 'b', name: 'Cement', due: 0 }]]);
  const list = await loadAllPages(s.getPage);
  assert.deepEqual(list.filter(m => m.name === 'Cement').map(m => m._id), ['a', 'b']);
});

test('duplicates are removed by _id', () => {
  assert.deepEqual(uniqueById([{ _id: 'a' }, { _id: 'b' }, { _id: 'a' }, {}, {}]).length, 4);
});

test('count differs from the server total: reloaded once, then fine', async () => {
  let round = 0;
  const getPage = async page => {
    if (page === 1) round += 1;
    // first round: page 2 repeats an item (the list moved); second round is right
    const pages = round === 1 ? [items(1, 2), items(2, 3)] : [items(1, 2), items(3, 4)];
    return { items: pages[page - 1], hasNextPage: page < 2, totalItems: 4 };
  };
  assert.deepEqual((await loadAllPages(getPage)).map(i => i._id), ['id1', 'id2', 'id3', 'id4']);
  assert.equal(round, 2);
});

test('count still differs after one reload: error, never partial totals', async () => {
  const s = server([items(1, 2), items(2, 3)], { total: 4 });
  await assert.rejects(loadAllPages(s.getPage), IncompleteListError);
  assert.deepEqual(s.calls, [1, 2, 1, 2]); // exactly one reload
});

test('a later page fails: error with the reason', async () => {
  const s = server([items(1, 2), items(3, 4)], { failOn: page => page === 2 });
  await assert.rejects(loadAllPages(s.getPage), err => err instanceof IncompleteListError && /Page 2/.test(err.message));
});

test('page 1 fails: the original error, as today', async () => {
  const s = server([items(1, 2)], { failOn: page => page === 1 });
  await assert.rejects(loadAllPages(s.getPage), err => !(err instanceof IncompleteListError) && err.message === 'Network Error');
});

test(`more than ${MAX_PAGES} pages: error`, async () => {
  const pages = Array.from({ length: MAX_PAGES + 1 }, (_, i) => items(i + 1, i + 1));
  const s = server(pages);
  await assert.rejects(loadAllPages(s.getPage), err => err instanceof IncompleteListError && /more than 20 pages/.test(err.message));
  assert.equal(s.calls.length, MAX_PAGES);
});

test('exactly 20 pages: fine', async () => {
  const pages = Array.from({ length: MAX_PAGES }, (_, i) => items(i + 1, i + 1));
  assert.equal((await loadAllPages(server(pages).getPage)).length, MAX_PAGES);
});

test('readPage: new server', () => {
  const p = readPage({ success: true, MaterialAvailable: [{ _id: 'a' }], pagination: { totalItems: 7, hasNextPage: true } }, 'MaterialAvailable');
  assert.deepEqual(p, { items: [{ _id: 'a' }], hasNextPage: true, totalItems: 7 });
});

test('readPage: old shapes and no pagination (one page, no total check)', () => {
  assert.deepEqual(readPage({ materials: [{ _id: 'a' }] }, 'MaterialUsed'), { items: [{ _id: 'a' }], hasNextPage: false, totalItems: null });
  assert.deepEqual(readPage({ MaterialUsed: null, pagination: { total: 3, hasNext: true } }, 'MaterialUsed'), { items: [], hasNextPage: true, totalItems: 3 });
  assert.deepEqual(readPage(undefined, 'MaterialAvailable'), { items: [], hasNextPage: false, totalItems: null });
});
