// Loads every page of a material list (GET /api/material, GET /api/material-usage).
// No imports, so Node's test runner can run materialPaging.test.ts on it directly.
//
// A material's batches can be on different pages. Grouping only page 1 would make a
// card's due too low or leave out a used-up batch, so the whole list is loaded first,
// or an error is thrown: never partial totals.

/** Pages are of 5,000 (the server's maximum), so 20 pages are 100,000 items. */
export const MAX_PAGES = 20;

export const INCOMPLETE_MESSAGE = 'Not all materials could be loaded, so totals and dues may be too low.';

/** Thrown when the full list couldn't be loaded. Show it with a retry button. */
export class IncompleteListError extends Error {
  constructor(reason: string) {
    super(`${INCOMPLETE_MESSAGE} ${reason}`);
    this.name = 'IncompleteListError';
  }
}

export interface PageAnswer {
  items: any[];
  hasNextPage: boolean;
  /** the server's count of the whole list; null when the server sent none (old server) */
  totalItems: number | null;
}

/** Reads one page answer. Works with the old server's shapes and a missing pagination. */
export const readPage = (body: any, listKey: 'MaterialAvailable' | 'MaterialUsed'): PageAnswer => {
  const b = body || {};
  const list = b[listKey] ?? b.materials;
  const p = b.pagination || {};
  const total = Number(p.totalItems ?? p.total);
  return {
    items: Array.isArray(list) ? list : [],
    hasNextPage: p.hasNextPage === true || p.hasNext === true,
    totalItems: p.totalItems !== undefined || p.total !== undefined ? (Number.isFinite(total) ? total : null) : null,
  };
};

/** One copy of each item, by _id. Items without an _id are all kept. */
export const uniqueById = (items: any[]): any[] => {
  const seen = new Set<string>();
  return items.filter(item => {
    const id = item?._id;
    if (id === undefined || id === null) return true;
    const key = String(id);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

const loadOnce = async (getPage: (page: number) => Promise<PageAnswer>) => {
  const first = await getPage(1); // a failure here is today's error, unchanged
  const items = [...first.items];
  let last = first;
  let page = 1;
  while (last.hasNextPage) {
    if (page >= MAX_PAGES) throw new IncompleteListError(`The list has more than ${MAX_PAGES} pages.`);
    page += 1;
    try {
      last = await getPage(page);
    } catch {
      throw new IncompleteListError(`Page ${page} couldn't be loaded.`);
    }
    items.push(...last.items);
  }
  return { items: uniqueById(items), totalItems: first.totalItems };
};

/**
 * Loads page 1, then more pages only while the server says there are more. Removes
 * duplicates by _id. If the count doesn't match the server's total (the list changed
 * while loading), loads it all once more, then throws IncompleteListError.
 */
export const loadAllPages = async (getPage: (page: number) => Promise<PageAnswer>): Promise<any[]> => {
  for (let attempt = 1; attempt <= 2; attempt++) {
    const { items, totalItems } = await loadOnce(getPage);
    if (totalItems === null || items.length === totalItems) return items;
  }
  throw new IncompleteListError('The list changed while it was loading.');
};
