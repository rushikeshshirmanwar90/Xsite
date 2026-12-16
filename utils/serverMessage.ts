// Reads the server's answers the same way everywhere. No imports, so Node's test
// runner can run serverMessage.test.ts on it directly.
//
// Works with the old server too: saved, savedCount, message and warnings may be missing.

type AnyRecord = Record<string, any>;

const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

/** The server's own text for a failed request (routes use `message` or `error`), else the fallback. */
export const serverMessage = (error: unknown, fallback: string): string => {
  const e = (error || {}) as AnyRecord;
  const data = e.response?.data ?? e.data;
  if (data && typeof data === 'object') {
    if (isText(data.message)) return data.message;
    if (isText(data.error)) return data.error;
  }
  if (isText(data)) return data;
  return fallback;
};

/** True when the request never got an answer: a timeout or a lost connection. */
export const isNoAnswer = (error: unknown): boolean => {
  const e = (error || {}) as AnyRecord;
  if (e.response) return false;
  const code = String(e.code || '');
  const text = String(e.message || '');
  return (
    code === 'ECONNABORTED' ||
    code === 'ETIMEDOUT' ||
    code === 'ERR_NETWORK' ||
    /timeout|network error|network request failed/i.test(text)
  );
};

export const PAYMENT_UNKNOWN_MESSAGE =
  'The payment may already be saved. Check the paid amount before trying again.';

/** Warnings the server added to a saved payment. The old server sends none. */
export const answerWarnings = (body: unknown): string[] => {
  const b = (body || {}) as AnyRecord;
  const list = b.data?.warnings ?? b.warnings;
  return Array.isArray(list) ? list.filter(isText) : [];
};

export interface PurchaseOutcome {
  savedCount: number;
  failedCount: number;
  /** each result in order, true when it was saved */
  saved: boolean[];
  /** the server's message about what to add again; undefined when the old server sent none */
  message: string | undefined;
}

/** How many materials of a POST /api/material were saved. Reads `saved`, else the old `success`. */
export const purchaseOutcome = (body: unknown): PurchaseOutcome => {
  const b = (body || {}) as AnyRecord;
  const results: AnyRecord[] = Array.isArray(b.results) ? b.results : [];
  const saved = results.map(r => (typeof r?.saved === 'boolean' ? r.saved : r?.success === true));
  const savedCount = saved.filter(Boolean).length;
  return {
    savedCount,
    failedCount: saved.length - savedCount,
    saved,
    message: isText(b.message) ? b.message : undefined,
  };
};
