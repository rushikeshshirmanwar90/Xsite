// One set of numbers for the Cost Summary, its PDF and its Excel file (payments plan, Step 20).
// No imports, so Node's test runner can run it. Money is in rupees here; the server's contract summary is in paise.

export interface Figures {
  cost: number;
  paid: number;
  due: number;
}

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const round = (v: number): number => Math.round(v * 100) / 100;

export const sumFigures = (list: Figures[]): Figures => ({
  cost: round(list.reduce((s, f) => s + f.cost, 0)),
  paid: round(list.reduce((s, f) => s + f.paid, 0)),
  due: round(list.reduce((s, f) => s + f.due, 0)),
});

/**
 * Contractor cost = approved work bills (P3), not the work logged. A contract with works carries the server's `summary`
 * (paise): cost is what was approved, paid is every payment (advance too), due is what the open bills still owe.
 * An old contract has no bills: its cost is the logged work, but never less than what was paid (money paid is a cost),
 * and its due is what is left of the logged work.
 */
export const contractorFigures = (c: { usedAmount?: unknown; totalPaid?: unknown; summary?: { approved: number; paid: number; dueNow: number } | null }): Figures => {
  if (c.summary) return { cost: round(c.summary.approved / 100), paid: round(c.summary.paid / 100), due: round(c.summary.dueNow / 100) };
  const logged = num(c.usedAmount);
  const paid = num(c.totalPaid);
  return { cost: round(Math.max(logged, paid)), paid: round(paid), due: round(Math.max(0, logged - paid)) };
};

/** Equipment and other costs are paid on the day entered (P5) */
export const equipmentFigures = (cost: unknown): Figures => ({ cost: round(num(cost)), paid: round(num(cost)), due: 0 });

export interface ContractWorkLine {
  name: string;
  unit: string;
  planned: number;
  done: number;
  rate: number;
  amount: number;
}

/** The works of a contract for a report: planned and done (quantity), rate and amount in rupees. Dropped works are left out. */
export const contractorWorks = (c: { workItems?: Array<{ name: string; unit: string; rate: number; qty: number; amount: number; billedQty?: number; isActive?: boolean }> }): ContractWorkLine[] =>
  (c.workItems ?? [])
    .filter((w) => w.isActive !== false)
    .map((w) => {
      const fixed = w.unit === 'fixed';
      return { name: w.name, unit: w.unit, planned: fixed ? 0 : num(w.qty), done: fixed ? 0 : num(w.billedQty), rate: fixed ? 0 : round(num(w.rate) / 100), amount: round(num(w.amount) / 100) };
    });

export interface WorkUsageLine {
  work: string;
  material: string;
  unit: string;
  qty: number;
  cost: number;
}

const key = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

/** Material used for each work, by material, "Not selected" last. `cost` is what Cost Summary counts for that usage. */
export const workUsage = (used: Array<{ name: string; unit: string; qnt: number; cost: number; work?: { name?: string } | null }>): WorkUsageLine[] => {
  const rows = new Map<string, WorkUsageLine & { none: boolean }>();
  for (const u of used) {
    const label = u.work?.name ? u.work.name.trim().replace(/\s+/g, ' ') : '';
    const k = `${label ? key(label) : '\u0000'}|${key(u.name)}|${u.unit}`;
    const row = rows.get(k) ?? { work: label || 'Not selected', material: u.name, unit: u.unit, qty: 0, cost: 0, none: !label };
    row.qty += num(u.qnt);
    row.cost += num(u.cost);
    rows.set(k, row);
  }
  return [...rows.values()]
    .sort((a, b) => Number(a.none) - Number(b.none) || a.work.localeCompare(b.work) || a.material.localeCompare(b.material))
    .map(({ work, material, unit, qty, cost }) => ({ work, material, unit, qty: round(qty), cost: round(cost) }));
};
