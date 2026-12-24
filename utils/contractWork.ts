// The contractor screens (payments plan, Steps 17 and 18): works and rates, work bills, the numbers.
// Money is whole paise; the form takes rupees as text. The server works out the real amounts; these
// are for what is shown while typing. No imports, so Node's test runner can run contractWork.test.mjs.

export const UNITS: { key: string; label: string }[] = [
  { key: 'sqft', label: 'sqft' },
  { key: 'rft', label: 'rft' },
  { key: 'cft', label: 'cft' },
  { key: 'point', label: 'point' },
  { key: 'nos', label: 'nos' },
  { key: 'fixed', label: 'fixed amount' },
];
export const COMMON_WORKS = ['Slab', 'Brickwork', 'Plaster', 'Tiles', 'Painting', 'Waterproofing'];

const num = (text: string): number | null => {
  const clean = String(text ?? '').replace(/,/g, '').trim();
  if (!/^\d+(\.\d+)?$/.test(clean)) return null;
  return Number(clean);
};

/** "5,000" as a quantity with up to 2 decimals; null when it isn't one */
export const parseQty = (text: string): number | null => {
  const n = num(text);
  if (n === null) return null;
  const h = Math.round(n * 100);
  return Math.abs(h - n * 100) > 1e-6 ? null : h / 100;
};

/** "180" or "180.50" rupees as paise */
export const parseRupeesToPaise = (text: string): number | null => {
  const clean = String(text ?? '').replace(/,/g, '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  const [w, f = ''] = clean.split('.');
  return Number(w) * 100 + Number(f.padEnd(2, '0'));
};

export const amountPaise = (ratePaise: number, qty: number): number => Math.round((ratePaise * Math.round(qty * 100)) / 100);

// ─── The works editor (assigning a contractor) ──────────────────────────────

export interface EditorRow {
  name: string;
  unit: string;
  qtyText: string;
  /** rupees; for a fixed work the amount */
  rateText: string;
}

const rowAmount = (r: EditorRow): number => {
  const money = parseRupeesToPaise(r.rateText);
  if (money === null) return 0;
  if (r.unit === 'fixed') return money;
  const qty = parseQty(r.qtyText);
  return qty === null ? 0 : amountPaise(money, qty);
};
export const rowAmountPaise = rowAmount;
export const editorTotal = (rows: EditorRow[]): number => rows.reduce((s, r) => s + rowAmount(r), 0);

export const validateEditor = (rows: EditorRow[]): string | null => {
  if (rows.length === 0) return 'Add at least one work';
  const seen = new Set<string>();
  for (const r of rows) {
    const name = r.name.trim().replace(/\s+/g, ' ');
    if (!name) return 'Give each work a name';
    const key = name.toLowerCase();
    if (seen.has(key)) return `"${name}" is in the list twice`;
    seen.add(key);
    const money = parseRupeesToPaise(r.rateText);
    if (r.unit === 'fixed') {
      if (money === null || money <= 0) return `Enter the amount for "${name}"`;
      continue;
    }
    const raw = num(r.qtyText);
    if (raw !== null && parseQty(r.qtyText) === null) return `The quantity of "${name}" can have 2 decimals at most`;
    const qty = parseQty(r.qtyText);
    if (qty === null || qty <= 0) return `Enter the quantity of "${name}"`;
    if (money === null || money <= 0) return `Enter the rate of "${name}"`;
  }
  return null;
};

/** The works as POST /api/contractor takes them (the amount of a rated work is not sent) */
export const editorBody = (rows: EditorRow[]) =>
  rows.map((r) => {
    const name = r.name.trim().replace(/\s+/g, ' ');
    const money = parseRupeesToPaise(r.rateText) ?? 0;
    return r.unit === 'fixed'
      ? { name, unit: 'fixed', amount: money }
      : { name, unit: r.unit, rate: money, qty: parseQty(r.qtyText) ?? 0 };
  });

// ─── The advance (adding a contractor) ─────────────────────────────────────

export interface AdvanceForm {
  /** rupees; empty = no advance */
  amountText: string;
  method: string | null;
  /** yyyy-mm-dd */
  dateText: string;
  /** a site with partners and nobody chosen yet */
  missingPaidBy: boolean;
}
export type AdvanceErrors = { advance?: string; method?: string; date?: string; paidBy?: string };

/** What is wrong with the advance; empty when it is fine or there is none. `today` is yyyy-mm-dd */
export const validateAdvance = (a: AdvanceForm, contractPaise: number, today: string): AdvanceErrors => {
  if (!a.amountText.trim()) return {};
  const paise = parseRupeesToPaise(a.amountText);
  if (paise === null) return { advance: 'Enter the advance in rupees' };
  if (paise === 0) return {};
  const errors: AdvanceErrors = {};
  if (paise > contractPaise) errors.advance = "The advance can't be more than the contract amount";
  if (!a.method) errors.method = 'Choose how you paid';
  const [y, m, d] = a.dateText.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a.dateText) || date.getMonth() !== m - 1 || date.getDate() !== d) errors.date = 'Enter the date as year-month-day';
  else if (a.dateText > today) errors.date = "The date can't be in the future";
  if (a.missingPaidBy) errors.paidBy = 'Choose who paid this';
  return errors;
};

/** A share of the contract in whole rupees, as typed text: "50000" */
export const shareText = (contractPaise: number, percent: number): string => String(Math.round((contractPaise * percent) / 10000));

// ─── A contract's figures (the list of contractors) ─────────────────────────

export interface ContractFigures {
  contract: number;
  /** every payment, the advance too */
  given: number;
  advance: number;
  due: number;
  /** what is left to give on the contract */
  balance: number;
  waiting: number;
}

interface ContractLike {
  status?: string;
  totalAmount?: unknown;
  usedAmount?: unknown;
  totalPaid?: unknown;
  payments?: { amount?: unknown; paymentType?: string }[];
  summary?: { contract: number; paid: number; dueNow: number; waitingApproval: number; discount?: number; advanceGiven?: number; balance?: number } | null;
}

/** Paise. The server's summary when the contract has works; else worked out from the contract itself */
export const contractFigures = (c: ContractLike): ContractFigures => {
  const paise = (v: unknown) => Math.round((Number(v) || 0) * 100);
  // Work that was never billed is closed with the contract: nothing more is to be given
  const left = (n: number) => (c.status === 'completed' ? 0 : Math.max(0, n));
  const advance = c.summary?.advanceGiven ?? (c.payments ?? []).filter((p) => p.paymentType === 'advance').reduce((s, p) => s + paise(p.amount), 0);
  if (c.summary) {
    const { contract, paid, dueNow, waitingApproval, discount = 0 } = c.summary;
    return { contract, given: paid, advance, due: dueNow, balance: left(c.summary.balance ?? contract - discount - paid), waiting: waitingApproval };
  }
  const contract = paise(c.totalAmount);
  const given = paise(c.totalPaid);
  return { contract, given, advance, due: Math.max(0, paise(c.usedAmount) - given), balance: left(contract - given), waiting: 0 };
};

export interface ContractBalance {
  id: string;
  name: string;
  work: string;
  projectId: string;
  figures: ContractFigures;
}

/** Contracts with money still to give, the biggest first. One whose amounts are hidden is left out */
export const contractsToGive = (
  contracts: (ContractLike & { _id: string; projectId?: unknown; contractType?: string; amountsHidden?: boolean; staffId?: { firstName?: string; lastName?: string } | null })[],
  projectId?: string | null,
): ContractBalance[] =>
  contracts
    .filter((c) => !c.amountsHidden && (!projectId || String(c.projectId) === projectId))
    .map((c) => ({
      id: String(c._id),
      name: `${c.staffId?.firstName ?? ''} ${c.staffId?.lastName ?? ''}`.trim() || 'Contractor',
      work: c.contractType || 'Contract',
      projectId: String(c.projectId ?? ''),
      figures: contractFigures(c),
    }))
    .filter((c) => c.figures.balance > 0)
    .sort((a, b) => b.figures.balance - a.figures.balance);

/** Works priced one by one: closed by the final settlement, and changed in the Rates tab */
export const hasWorkRates = (c: { workItems?: { unit?: string; isActive?: boolean }[] } | null | undefined): boolean => {
  const works = (c?.workItems ?? []).filter((w) => w.isActive !== false);
  return works.length > 1 || works.some((w) => w.unit !== 'fixed');
};

/**
 * Closed by the final settlement, which uses the advance on what is due: any contract with rates or
 * with work bills. A fixed amount paid without bills is simply marked complete.
 */
export const closesBySettlement = (c: {
  workItems?: { unit?: string; isActive?: boolean }[];
  summary?: { approved: number; waitingApproval: number } | null;
}): boolean => hasWorkRates(c) || (!!c.summary && c.summary.approved + c.summary.waitingApproval > 0);

// ─── The work bill ──────────────────────────────────────────────────────────

export interface WorkRef {
  id: string;
  name: string;
  unit: string;
  rate: number;
  qty: number;
  billedQty: number;
  amount?: number;
  /** paise already billed on this work */
  billedAmount?: number;
}

export interface BillLine {
  id: string;
  name: string;
  unit: string;
  rate: number;
  qty: number;
  amount: number;
  before: number;
  left: number;
  /** more than the plan has left */
  over: boolean;
}

/**
 * The lines the person filled in (empty ones are left out). Money is what is typed; for a work with a rate the quantity
 * is amount ÷ rate, as the server works it out. `before` and `left` are paise.
 */
export const billLines = (works: WorkRef[], typed: Record<string, string>): BillLine[] => {
  const out: BillLine[] = [];
  for (const w of works) {
    const money = parseRupeesToPaise(typed[w.id] ?? '');
    if (money === null || money <= 0) continue;
    const fixed = w.unit === 'fixed';
    const qty = fixed ? 1 : w.rate > 0 ? Math.round((money / w.rate) * 100) / 100 : 0;
    if (qty <= 0) continue;
    const planned = w.amount ?? (fixed ? 0 : amountPaise(w.rate, w.qty));
    const before = fixed ? w.billedQty : w.billedAmount ?? amountPaise(w.rate, w.billedQty);
    const over = fixed ? before + money > planned : Math.round((w.billedQty + qty) * 100) > Math.round(w.qty * 100);
    out.push({ id: w.id, name: w.name, unit: w.unit, rate: fixed ? 0 : w.rate, qty, amount: money, before, left: planned - before - money, over });
  }
  return out;
};
export const billTotal = (lines: BillLine[]): number => lines.reduce((s, l) => s + l.amount, 0);

/** POST /api/contractor/[id]/bills: the amount of each work; null when nothing was filled in */
export const billBody = (
  works: WorkRef[],
  typed: Record<string, string>,
  extra: { note?: string; date?: string; photos?: string[]; requestId: string; confirmOverPlan?: boolean; overPlanReason?: string }
) => {
  const lines = billLines(works, typed);
  if (lines.length === 0) return null;
  const note = extra.note?.trim();
  return {
    items: lines.map((l) => ({ workItemId: l.id, amount: l.amount })),
    ...(extra.date ? { billDate: extra.date } : {}),
    ...(note ? { note } : {}),
    ...(extra.photos && extra.photos.length ? { photos: extra.photos } : {}),
    ...(extra.confirmOverPlan ? { confirmOverPlan: true, overPlanReason: extra.overPlanReason } : {}),
    requestId: extra.requestId,
  };
};

export const percentLabel = (done: number, planned: number): string =>
  planned > 0 ? `${Math.min(100, Math.round((done / planned) * 100))}%` : '0%';

// ─── Remembering the builder's last rate for each work ──────────────────────

const rateKey = (name: string, unit: string) => `${name.trim().replace(/\s+/g, ' ').toLowerCase()}|${unit}`;
export const rememberRate = (memory: Record<string, number>, name: string, unit: string, rupees: number): Record<string, number> => ({
  ...memory,
  [rateKey(name, unit)]: rupees,
});
export const rateSuggestion = (memory: Record<string, number>, name: string, unit: string): number | null => memory[rateKey(name, unit)] ?? null;
