// The one "Record payment" sheet (payments plan, Step 15): its checks, the preview of which
// bills the money settles, the request id rule and the body each route understands.
// Amounts here are whole paise; the old routes take rupees, so the body builders convert once.
// No imports, so Node's test runner can run recordPayment.test.mjs on it directly.

export interface SettleBill {
  id: string;
  label: string;
  /** paise still due */
  due: number;
  /** yyyy-mm-dd or an ISO date; none sorts last */
  date?: string | null;
}

export interface SettleRow {
  id: string;
  label: string;
  amount: number;
  fully: boolean;
}

/** "1,500" and "12.5" as paise; null for anything that isn't a whole number of paise */
export const parseRupees = (text: string): number | null => {
  const clean = String(text ?? '').replace(/,/g, '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  const [whole, frac = ''] = clean.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
};

/** Which bills the payment pays, oldest first, each up to its due; `left` is money no bill takes */
export const settlePreview = (bills: SettleBill[], amountPaise: number): { rows: SettleRow[]; left: number; remaining: number } => {
  const sorted = bills
    .map((b, i) => ({ b, i }))
    .sort((x, y) => {
      const a = x.b.date ? +new Date(x.b.date) : Infinity;
      const b = y.b.date ? +new Date(y.b.date) : Infinity;
      return a === b ? x.i - y.i : a < b ? -1 : 1;
    })
    .map((x) => x.b);
  let left = Math.max(0, amountPaise);
  const rows: SettleRow[] = [];
  let remaining = 0;
  for (const b of sorted) {
    const part = Math.min(left, Math.max(0, b.due));
    if (part > 0) rows.push({ id: b.id, label: b.label, amount: part, fully: part === b.due });
    left -= part;
    remaining += Math.max(0, b.due) - part;
  }
  return { rows, left, remaining };
};

const pad = (n: number) => String(n).padStart(2, '0');
export const todayYmd = (now = new Date()) => `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
export const ymdToDate = (ymd: string) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0);
};

const rupeeWords = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export type PaidByValue = { type: 'pool' } | { type: 'partner'; partnerId: string };

export interface SheetCheck {
  amountText: string;
  /** paise owed on what this payment covers */
  duePaise: number;
  method: string | null;
  /** yyyy-mm-dd */
  dateText: string;
  needsPaidBy: boolean;
  paidBy: PaidByValue | null;
  /** A contractor's advance may be more than the due (the server checks the rest) */
  allowAboveDue?: boolean;
  /** Something stays due after this payment and the place wants to know when it will be paid */
  askNextDate?: boolean;
  nextDateText?: string;
  today?: string;
}

export interface SheetCheckResult {
  ok: boolean;
  amountPaise: number;
  errors: { amount?: string; method?: string; date?: string; paidBy?: string; nextDate?: string };
}

export const validateSheet = (c: SheetCheck): SheetCheckResult => {
  const errors: SheetCheckResult['errors'] = {};
  const paise = parseRupees(c.amountText);
  if (paise === null || paise <= 0) errors.amount = 'Enter the amount you paid';
  else if (paise > c.duePaise && !c.allowAboveDue) errors.amount = `You owe ${rupeeWords(c.duePaise)}. Enter that or less.`;
  if (!c.method) errors.method = 'Choose how you paid';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(c.dateText) || Number.isNaN(+ymdToDate(c.dateText))) errors.date = 'Enter the date as day-month-year';
  else if (c.dateText > (c.today ?? todayYmd())) errors.date = "The date can't be in the future";
  if (c.needsPaidBy && !c.paidBy) errors.paidBy = 'Choose who paid this';
  // What is still owed needs a date for the next payment (never in the past)
  if (c.askNextDate && paise !== null && paise > 0 && paise < c.duePaise) {
    const next = c.nextDateText ?? '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(next) || Number.isNaN(+ymdToDate(next))) errors.nextDate = 'Set when the rest will be paid';
    else if (next < (c.today ?? todayYmd())) errors.nextDate = "The date can't be in the past";
  }
  return { ok: Object.keys(errors).length === 0, amountPaise: paise ?? 0, errors };
};

/**
 * After a failed try: keep the same request id (a repeat is saved once) when the money may have
 * been saved or the order was busy; make a new one when the server refused and saved nothing.
 */
export const keepRequestId = (status: number | undefined): boolean => status === undefined || status >= 500 || status === 409;

// ─── The body each route understands ────────────────────────────────────────

export interface SheetInput {
  amountPaise: number;
  method: string;
  /** yyyy-mm-dd */
  date: string;
  reference?: string;
  note?: string;
  paidBy?: PaidByValue | null;
  /** yyyy-mm-dd: when the rest will be paid (only where it was asked) */
  nextPromiseDate?: string;
  requestId: string;
}

const text = (v: string | undefined) => (v && v.trim() ? v.trim() : undefined);
const rupees = (paise: number) => paise / 100;

/** POST /api/material/payment: batches of one site; `paidBy` only on a partnership site */
export const materialPaymentBody = (clientId: string, projectId: string, batchIds: string[], i: SheetInput, partnership: boolean) => ({
  clientId,
  projectId,
  materialIds: batchIds,
  amountPaid: rupees(i.amountPaise),
  method: i.method,
  paymentDate: i.date,
  reference: text(i.reference),
  note: text(i.note),
  paidBy: partnership ? i.paidBy ?? undefined : undefined,
  requestId: i.requestId,
});

/** POST /api/suppliers/[vendorId]/payments: that route has no reference field, so it joins the note */
export const shopPaymentBody = (i: SheetInput, orderId?: string) => ({
  amount: rupees(i.amountPaise),
  method: i.method,
  note: [text(i.reference), text(i.note)].filter(Boolean).join('. ') || undefined,
  ...(orderId ? { orderId } : {}),
  requestId: i.requestId,
});

const METHOD_WORDS: Record<string, string> = { cash: 'Cash', upi: 'UPI', bank: 'Bank transfer', cheque: 'Cheque', other: 'Other' };

/** PATCH /api/contractor: a contract payment has a type, a date and notes; the method goes into the notes */
export const contractorPaymentBody = (contractorId: string, i: SheetInput, paymentType: string) => ({
  contractorId,
  action: 'add_payment',
  amount: rupees(i.amountPaise),
  paymentType,
  notes: [METHOD_WORDS[i.method] ?? i.method, text(i.reference), text(i.note)].filter(Boolean).join('. '),
  paymentDate: i.date,
  ...(i.nextPromiseDate ? { commitmentDate: i.nextPromiseDate } : {}),
  requestId: i.requestId,
});
