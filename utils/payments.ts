// Display rules for the Payments screen (payments plan, Step 13). The server's answers are
// GET /api/payments/overview, /api/payments and /api/payees: amounts in whole paise, and the
// server decides who may see them (a screen that gets 403 shows no money at all).
// No imports, so Node's test runner can run payments.test.mjs on it directly.

export interface PageOf<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
  hasMore: boolean;
}

export interface OverviewAnswer {
  owe: number;
  overdue: number;
  next7Days: number;
  later: number;
  noDate: number;
  awaitingApproval: number;
  advance: number;
  paidThisMonth: number;
  vendors: { due: number };
  contractors: { due: number };
}

export interface Balance {
  billed: number;
  paid: number;
  due: number;
  advance: number;
  awaitingApproval: number;
}

export interface PayeeRow {
  id: string;
  type: string;
  name: string;
  phone?: string;
  upiId?: string;
  /** Set when this vendor is a shop on Xsite */
  vendorId?: string;
  balance: Balance;
  overdue: number;
  nextDue?: string;
}

export interface PaymentAllocation {
  billId: string;
  projectId: string;
  amount: number;
  billNo?: string;
  kind?: string;
  billDate?: string;
}

export interface PaymentRow {
  id: string;
  payee: { id: string; name: string; type: string };
  amount: number;
  partial?: boolean;
  date: string;
  method: string;
  reference?: string;
  note?: string;
  proof?: string;
  recordedBy?: { id: string; name?: string };
  paidBy?: unknown;
  paidByName?: string;
  allocations: PaymentAllocation[];
  advance?: number;
  reversed: boolean;
  isReversal: boolean;
  reversesId?: string;
  reason?: string;
}

export interface OtherCostRow {
  id: string;
  kind: 'equipment' | 'other';
  title: string;
  projectId: string;
  amount: number;
  date: string;
}

export type PaymentsTab = 'toPay' | 'paid' | 'vendors' | 'contractors';
export const TABS: { key: PaymentsTab; title: string }[] = [
  { key: 'toPay', title: 'To pay' },
  { key: 'paid', title: 'Paid' },
  { key: 'vendors', title: 'Vendors' },
  { key: 'contractors', title: 'Contractors' },
];

export const METHODS: { key: string; label: string }[] = [
  { key: 'cash', label: 'Cash' },
  { key: 'upi', label: 'UPI' },
  { key: 'bank', label: 'Bank transfer' },
  { key: 'cheque', label: 'Cheque' },
  { key: 'other', label: 'Other' },
];

export const methodLabel = (method: string | null | undefined): string => {
  if (!method) return 'Not recorded';
  return METHODS.find((m) => m.key === method)?.label ?? method;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY = 24 * 60 * 60 * 1000;

/** "₹4,85,000", "₹12.50", "-₹5,000"; empty for an amount the server didn't send */
export const moneyText = (paise: number | null | undefined): string => {
  if (paise === null || paise === undefined || Number.isNaN(Number(paise))) return '';
  const value = Number(paise);
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  const rupees = Math.floor(abs / 100);
  const rest = Math.round(abs % 100);
  const digits = String(rupees);
  const head = digits.slice(0, -3);
  const grouped = (head ? head.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' : '') + digits.slice(-3);
  return `${sign}₹${grouped}${rest ? `.${String(rest).padStart(2, '0')}` : ''}`;
};

/** "2 Dec", "2 Dec 2026" */
export const shortDate = (value: string | Date | null | undefined, withYear = false): string => {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(+d)) return '';
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${withYear ? ` ${d.getFullYear()}` : ''}`;
};

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export type RangeKey = 'all' | 'month' | '30days' | 'lastMonth';
export const RANGES: { key: RangeKey; label: string }[] = [
  { key: 'all', label: 'All time' },
  { key: 'month', label: 'This month' },
  { key: '30days', label: 'Last 30 days' },
  { key: 'lastMonth', label: 'Last month' },
];

export const rangeOf = (key: RangeKey, now = new Date()): { from?: string; to?: string } => {
  if (key === 'month') return { from: ymd(new Date(now.getFullYear(), now.getMonth(), 1)), to: ymd(new Date(now.getFullYear(), now.getMonth() + 1, 0)) };
  if (key === 'lastMonth') return { from: ymd(new Date(now.getFullYear(), now.getMonth() - 1, 1)), to: ymd(new Date(now.getFullYear(), now.getMonth(), 0)) };
  if (key === '30days') return { from: ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 30)), to: ymd(now) };
  return {};
};

export interface Filters {
  projectId?: string | null;
  method?: string | null;
  range?: RangeKey;
  q?: string;
}

const compact = <T extends Record<string, unknown>>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '')) as Record<string, string | number>;

export const PAYMENTS_LIMIT = 20;
export const PAYEES_LIMIT = 30;

export const paymentsParams = (clientId: string, f: Filters, page: number, now = new Date()) =>
  compact({ clientId, projectId: f.projectId, method: f.method, ...rangeOf(f.range ?? 'all', now), page, limit: PAYMENTS_LIMIT });

export const payeesParams = (clientId: string, type: 'vendor' | 'contractor', f: Filters, page: number) =>
  compact({ clientId, type, projectId: f.projectId, q: f.q?.trim(), sort: 'due', page, limit: PAYEES_LIMIT });

// ─── To pay ─────────────────────────────────────────────────────────────────

export type DueBucket = 'overdue' | 'week' | 'later' | 'noDate';

/** Under the payee's earliest pay-by date: past, within 7 days (today counts), later, or none */
export const dueBucket = (p: Pick<PayeeRow, 'nextDue'>, now = new Date()): DueBucket => {
  if (!p.nextDue) return 'noDate';
  const t = +new Date(p.nextDue);
  if (Number.isNaN(t)) return 'noDate';
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (t < today) return 'overdue';
  return t < today + 8 * DAY ? 'week' : 'later';
};

const TITLES: Record<DueBucket, string> = { overdue: 'Overdue', week: 'Next 7 days', later: 'Later', noDate: 'No pay-by date' };

export const groupToPay = (rows: PayeeRow[], now = new Date()) => {
  const groups = (['overdue', 'week', 'later', 'noDate'] as DueBucket[]).map((key) => ({
    key,
    title: TITLES[key],
    rows: rows.filter((r) => r.balance.due > 0 && dueBucket(r, now) === key).sort((a, b) => b.balance.due - a.balance.due || a.name.localeCompare(b.name)),
    total: 0,
  }));
  groups.forEach((g) => (g.total = g.rows.reduce((s, r) => s + r.balance.due, 0)));
  return groups.filter((g) => g.rows.length > 0);
};

// ─── Promised dates ─────────────────────────────────────────────────────────

/** GET /api/payment-commitment: a date given for a payment that is still open. Amount in rupees */
export interface PromiseRow {
  _id: string;
  entityType: 'material' | 'contractor';
  entityLabel: string;
  vendorName?: string;
  projectId: string;
  projectName: string;
  amountDue: number;
  commitmentDate: string;
  status: string;
}

/** What is still open, the earliest date first */
export const openPromises = (rows: PromiseRow[], f: { projectId?: string | null; type?: PromiseRow['entityType'] } = {}): PromiseRow[] =>
  rows
    .filter((r) => r.status !== 'resolved' && r.amountDue > 0 && (!f.projectId || String(r.projectId) === f.projectId) && (!f.type || r.entityType === f.type))
    .sort((a, b) => +new Date(a.commitmentDate) - +new Date(b.commitmentDate) || b.amountDue - a.amountDue);

/** "3 days late", "Due today", "Due in 5 days"; soon = within 3 days, as on the Home banner */
export const promiseTiming = (date: string, now = new Date()): { tone: 'late' | 'soon' | 'later'; text: string } => {
  const d = new Date(date);
  if (Number.isNaN(+d)) return { tone: 'soon', text: 'No date' };
  const days = Math.round((+new Date(d.getFullYear(), d.getMonth(), d.getDate()) - +new Date(now.getFullYear(), now.getMonth(), now.getDate())) / DAY);
  if (days < 0) return { tone: 'late', text: days === -1 ? '1 day late' : `${-days} days late` };
  if (days === 0) return { tone: 'soon', text: 'Due today' };
  return { tone: days <= 3 ? 'soon' : 'later', text: days === 1 ? 'Due tomorrow' : `Due in ${days} days` };
};

/** The total each tab shows; null while it isn't known (never 0) */
export const tabTotal = (tab: PaymentsTab, overview: Pick<OverviewAnswer, 'owe'> & { vendors: { due: number }; contractors: { due: number } } | null, paidSum: number | undefined): number | null => {
  if (tab === 'paid') return paidSum === undefined ? null : paidSum;
  if (!overview) return null;
  if (tab === 'vendors') return overview.vendors.due;
  if (tab === 'contractors') return overview.contractors.due;
  return overview.owe;
};

// ─── Payments ───────────────────────────────────────────────────────────────

export const canReverse = (p: Pick<PaymentRow, 'reversed' | 'isReversal'>, isOwnerOrAdmin: boolean): boolean =>
  isOwnerOrAdmin && !p.reversed && !p.isReversal;

/** Adds the next page to the list; a row that is already there is not shown twice */
export const appendPage = <T extends { id: string }>(old: PageOf<T> | null, next: PageOf<T>): PageOf<T> => {
  if (!old) return next;
  const seen = new Set(old.items.map((i) => i.id));
  return { ...next, items: [...old.items, ...next.items.filter((i) => !seen.has(i.id))] };
};

export const paymentLine = (p: Pick<PaymentRow, 'method' | 'date' | 'reversed' | 'isReversal'>): string =>
  [methodLabel(p.method), shortDate(p.date), p.isReversal ? 'Reversal' : p.reversed ? 'Reversed' : ''].filter(Boolean).join(' · ');

const KIND_WORDS: Record<string, string> = { material: 'Material', shop_order: 'Shop order', work: 'Work', other: 'Other' };

export const allocationLine = (a: Pick<PaymentAllocation, 'billNo' | 'kind' | 'billDate' | 'amount'>): string =>
  [`${KIND_WORDS[a.kind ?? ''] ?? ''} bill${a.billNo ? ` ${a.billNo}` : ''}`.trim(), shortDate(a.billDate), moneyText(a.amount)].filter(Boolean).join(' · ');

export const paidByLine = (p: Pick<PaymentRow, 'paidByName'>): string | null =>
  !p.paidByName ? null : p.paidByName === 'Pool' ? 'Paid from the pool' : `Paid by ${p.paidByName}`;

const REQUEST_ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
export const newRequestId = (prefix: string): string => {
  let rand = '';
  for (let i = 0; i < 16; i++) rand += REQUEST_ID_ALPHABET[Math.floor(Math.random() * REQUEST_ID_ALPHABET.length)];
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
};

/** The body of a reversal, or null when no reason was given */
export const reverseBody = (clientId: string, reason: string, requestId: string) => {
  const text = reason.trim();
  return text ? { clientId, reason: text, requestId } : null;
};

// ─── PDF and Excel ──────────────────────────────────────────────────────────

export interface ExportTable {
  title: string;
  header: string[];
  rows: (string | number)[][];
  /** rupees */
  total: number;
  totalLabel: string;
}

export const exportRowsOf = (tab: PaymentsTab, items: (PaymentRow | PayeeRow)[]): ExportTable => {
  if (tab === 'paid') {
    const rows = items as PaymentRow[];
    return {
      title: 'Payments made',
      header: ['Date', 'Paid to', 'Method', 'Reference', 'Amount (₹)', 'Note'],
      rows: rows.map((p) => [
        shortDate(p.date, true), p.payee.name, methodLabel(p.method), p.reference ?? '', p.amount / 100,
        p.isReversal ? 'Reversal' : p.reversed ? 'Reversed' : p.note ?? '',
      ]),
      total: rows.filter((p) => !p.reversed && !p.isReversal).reduce((s, p) => s + p.amount, 0) / 100,
      totalLabel: 'Total paid',
    };
  }
  const rows = items as PayeeRow[];
  return {
    title: tab === 'contractors' ? 'Contractors' : tab === 'vendors' ? 'Vendors' : 'To pay',
    header: ['Name', 'Billed (₹)', 'Paid (₹)', 'Due (₹)', 'Overdue (₹)'],
    rows: rows.map((r) => [r.name, r.balance.billed / 100, r.balance.paid / 100, r.balance.due / 100, r.overdue / 100]),
    total: rows.reduce((s, r) => s + r.balance.due, 0) / 100,
    totalLabel: 'Total due',
  };
};

// ─── One vendor's account (Step 14): GET /api/payees/[id] ───────────────────

export interface AccountBill {
  id: string;
  projectId: string;
  projectName?: string;
  kind: string;
  billNo?: string;
  billDate: string;
  total: number;
  discount: number;
  held: number;
  paid: number;
  due: number;
  status: string;
  itemCount: number;
}

export interface PayeeAccount {
  payee: { id: string; type: string; name: string; phone?: string; upiId?: string; vendorId?: string };
  balance: Balance;
  dueBySite: { projectId: string; projectName?: string; billed: number; paid: number; due: number }[];
  materials: { name: string; unit?: string; qty: number; amount: number }[];
  /** What can be paid today: one entry per site, with the stock batches the open bills cover */
  payTargets: { projectId: string; projectName?: string; due: number; batchIds: string[] }[];
  bills: PageOf<AccountBill>;
  payments: PageOf<PaymentRow> & { sum: number };
}
