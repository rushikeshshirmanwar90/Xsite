// Display rules for "Bought from" in the material popup and the "All purchases"
// screen (payments plan, Step 7). The server's answer is GET /api/material/purchases:
// amounts in whole paise, and no amounts at all for staff who may not see them.
// No imports, so Node's test runner can run materialPurchases.test.mjs on it directly.

export interface PurchaseLine {
  date: string | null;
  qty: number;
  rate?: number;
  amount?: number;
  photos?: string[];
}

export interface PurchaseVendor {
  name: string;
  qty: number;
  notRecorded?: boolean;
  avgRate?: number;
  amount?: number;
  /** null when it isn't known (never shown as 0) */
  paid?: number | null;
  due?: number | null;
  lastBoughtAt?: string | null;
  payBy?: string | null;
  batchIds?: string[];
  purchases: PurchaseLine[];
}

export interface MaterialPurchasesAnswer {
  amountsHidden?: boolean;
  totals: { vendors: number; qty: number; amount?: number; paid?: number | null; due?: number | null };
  vendors: PurchaseVendor[];
}

/** What the Pay button needs: which vendor, which batches, and how much is due, in rupees */
export interface PayTarget {
  name: string;
  batchIds: string[];
  dueRupees: number;
}

/** True only when the server sent amounts. An old or unknown answer never shows any. */
export const hasAmounts = (answer: MaterialPurchasesAnswer | null | undefined): boolean =>
  !!answer && answer.amountsHidden === false && Array.isArray(answer.vendors);

/** Paise as rupees ("₹35,000", "₹12.50"). null for an unknown amount, so the screen can leave it out. */
export const rupeesText = (paise: number | null | undefined): string | null => {
  if (paise === null || paise === undefined || Number.isNaN(Number(paise))) return null;
  const rupees = Number(paise) / 100;
  const whole = Math.abs(paise % 100) < 0.5;
  return `₹${rupees.toLocaleString('en-IN', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`;
};

const SHOWN_FIRST = 3;

/** Vendors by amount (quantity when there are no amounts), the unrecorded row last; 3 shown until "Show all" */
export const vendorsToShow = <T extends { name: string; qty: number; amount?: number; notRecorded?: boolean }>(
  vendors: T[],
  showAll: boolean
): { shown: T[]; hidden: number } => {
  const sorted = [...vendors].sort(
    (a, b) =>
      Number(!!a.notRecorded) - Number(!!b.notRecorded) ||
      (b.amount ?? b.qty) - (a.amount ?? a.qty) ||
      a.name.localeCompare(b.name)
  );
  const shown = showAll ? sorted : sorted.slice(0, SHOWN_FIRST);
  return { shown, hidden: sorted.length - shown.length };
};

/** The Pay button of one vendor: only with money due, known amounts and batches to pay */
export const payTargetOf = (vendor: PurchaseVendor): PayTarget | null => {
  const due = vendor.due;
  const ids = vendor.batchIds;
  if (vendor.notRecorded || typeof due !== 'number' || due <= 0 || !Array.isArray(ids) || ids.length === 0) return null;
  return { name: vendor.name, batchIds: ids, dueRupees: due / 100 };
};

/** "Paid", "Due ₹15,000", or that the payment isn't known; null when the server sent no amounts */
export const vendorLine = (vendor: PurchaseVendor): string | null => {
  if (vendor.paid === undefined && vendor.due === undefined) return null;
  if (vendor.paid === null || vendor.due === null || vendor.due === undefined) return 'Payment not recorded';
  return vendor.due > 0 ? `Due ${rupeesText(vendor.due)}` : 'Paid';
};

export interface PurchaseRow extends PurchaseLine {
  vendor: string;
}

/** Every purchase, newest first, optionally of one vendor only */
export const allPurchases = (vendors: PurchaseVendor[] | null | undefined, vendorName: string | null): PurchaseRow[] =>
  (vendors ?? [])
    .filter((v) => !vendorName || v.name === vendorName)
    .flatMap((v) => (v.purchases ?? []).map((p) => ({ ...p, vendor: v.name })))
    .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));

type Param = string | string[] | undefined;
const first = (p: Param): string => (Array.isArray(p) ? p[0] : p) ?? '';

/** The "All purchases" screen's route parameters (expo-router gives strings or arrays) */
export const purchasesParams = (params: Record<string, Param>) => {
  let specs: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(first(params.specs) || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) specs = parsed;
  } catch {
    specs = {};
  }
  return {
    projectId: first(params.projectId),
    name: first(params.name),
    unit: first(params.unit),
    specs,
    vendor: first(params.vendor) || null,
  };
};
