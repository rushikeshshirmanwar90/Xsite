// Cost and due of material stock batches. No imports, so Node's test runner can
// run materialCost.test.ts on it directly (payments plan, Step 3B, D2).
//
// Works with the old server too: a missing billAmount falls back to totalCost.

/** The money fields of a stock batch or usage entry, as the API sends them. */
export interface MaterialMoney {
  qnt?: unknown;
  perUnitCost?: unknown;
  cost?: unknown; // old records: per-unit cost
  totalCost?: unknown;
  billAmount?: unknown; // set by the server once stock was moved to or from another site
  amountPaid?: unknown;
  paymentStatus?: unknown;
}

const toNumber = (value: unknown): number => {
  if (value === null || value === undefined || value === '') return 0;
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

const isSet = (value: unknown): boolean =>
  value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));

const roundMoney = (value: number): number => Math.round(value * 100) / 100;

/** Rate for one unit, or null when the record has none. A rate of 0 counts as none. */
export const materialRate = (m: MaterialMoney): number | null => {
  const raw = isSet(m.perUnitCost) ? m.perUnitCost : m.cost;
  const rate = toNumber(raw);
  return rate > 0 ? rate : null;
};

/**
 * Cost of a record: quantity × rate. totalCost is used only when there is no rate.
 * Usage lowers a batch's quantity but not its totalCost, so totalCost would count
 * used material twice (once here, once in the usage entry).
 */
export const materialCost = (m: MaterialMoney, qty?: number): number => {
  const quantity = qty === undefined ? toNumber(m.qnt) : toNumber(qty);
  const rate = materialRate(m);
  if (rate !== null) return quantity * rate;
  return toNumber(m.totalCost);
};

/** Total cost of stock records and usage entries together, as Cost Summary counts it. */
export const totalMaterialCost = (records: MaterialMoney[]): number =>
  (records || []).reduce((sum, m) => sum + materialCost(m || {}), 0);

/** Only a batch with a payment status has a due, as on the server. */
export const hasPaymentStatus = (m: MaterialMoney): boolean =>
  typeof m.paymentStatus === 'string' && m.paymentStatus !== '';

/** What was billed for the batch: billAmount when the server set it (0 counts), else totalCost. */
export const materialBill = (m: MaterialMoney): number =>
  isSet(m.billAmount) ? toNumber(m.billAmount) : toNumber(m.totalCost);

/** Due on one batch: (billAmount ?? totalCost) − amountPaid, never below 0. */
export const materialDue = (m: MaterialMoney): number => {
  if (!hasPaymentStatus(m)) return 0;
  return Math.max(0, roundMoney(materialBill(m) - toNumber(m.amountPaid)));
};

export type GroupPaymentStatus = 'full' | 'partial' | 'unpaid';

export interface GroupPayment {
  /** false when no batch has a payment status: the card shows no payment tag */
  tracked: boolean;
  bill: number;
  paid: number;
  /** sum of each batch's own due, so an overpaid batch can't hide another's due */
  due: number;
  status: GroupPaymentStatus | undefined;
}

/** Payment of a material card: each batch's due first, then added up. */
export const groupPayment = (batches: MaterialMoney[]): GroupPayment => {
  const tracked = (batches || []).filter(b => b && hasPaymentStatus(b));
  if (tracked.length === 0) return { tracked: false, bill: 0, paid: 0, due: 0, status: undefined };
  const bill = roundMoney(tracked.reduce((s, b) => s + materialBill(b), 0));
  const paid = roundMoney(tracked.reduce((s, b) => s + toNumber(b.amountPaid), 0));
  const due = roundMoney(tracked.reduce((s, b) => s + materialDue(b), 0));
  const status: GroupPaymentStatus = due <= 0.01 ? 'full' : paid > 0 ? 'partial' : 'unpaid';
  return { tracked: true, bill, paid, due, status };
};

/** Stock left on a batch; used to hide batches at 0 from the use, transfer and add-stock lists. */
export const hasStockLeft = (m: { quantity?: unknown; qnt?: unknown }): boolean =>
  toNumber(m.quantity !== undefined ? m.quantity : m.qnt) > 0;
