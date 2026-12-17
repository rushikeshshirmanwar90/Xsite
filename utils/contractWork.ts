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

// ─── The work bill ──────────────────────────────────────────────────────────

export interface WorkRef {
  id: string;
  name: string;
  unit: string;
  rate: number;
  qty: number;
  billedQty: number;
  amount?: number;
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

/** The lines the person filled in (empty ones are left out), with billed before, left after and the amount */
export const billLines = (works: WorkRef[], typed: Record<string, string>): BillLine[] => {
  const out: BillLine[] = [];
  for (const w of works) {
    const text = typed[w.id];
    if (text === undefined || text.trim() === '') continue;
    if (w.unit === 'fixed') {
      const money = parseRupeesToPaise(text);
      if (money === null || money <= 0) continue;
      const planned = w.amount ?? 0;
      out.push({ id: w.id, name: w.name, unit: w.unit, rate: 0, qty: 1, amount: money, before: w.billedQty, left: planned - w.billedQty - money, over: w.billedQty + money > planned });
      continue;
    }
    const qty = parseQty(text);
    if (qty === null || qty <= 0) continue;
    out.push({
      id: w.id, name: w.name, unit: w.unit, rate: w.rate, qty, amount: amountPaise(w.rate, qty),
      before: w.billedQty, left: Math.round((w.qty - w.billedQty - qty) * 100) / 100, over: Math.round((w.billedQty + qty) * 100) > Math.round(w.qty * 100),
    });
  }
  return out;
};
export const billTotal = (lines: BillLine[]): number => lines.reduce((s, l) => s + l.amount, 0);

/** POST /api/contractor/[id]/bills: quantities only (a fixed work sends its amount); null when nothing was filled in */
export const billBody = (
  works: WorkRef[],
  typed: Record<string, string>,
  extra: { note?: string; date?: string; photos?: string[]; requestId: string; confirmOverPlan?: boolean; overPlanReason?: string }
) => {
  const lines = billLines(works, typed);
  if (lines.length === 0) return null;
  const note = extra.note?.trim();
  return {
    items: lines.map((l) => (l.unit === 'fixed' ? { workItemId: l.id, amount: l.amount } : { workItemId: l.id, qty: l.qty })),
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
