import { domain } from '@/lib/domain';
import { getAuthHeaders } from '@/utils/axiosConfig';
import { loadAllPages, readPage } from '@/utils/materialPaging';
import { groupPayment, materialCost } from '@/utils/materialCost';
import { workUsage, type WorkUsageLine } from '@/utils/costNumbers';

export interface MaterialStockRow {
  name: string;
  unit: string;
  specs: Record<string, any>;
  totalImported: number;
  totalUsed: number;
  currentlyAvailable: number;
  perUnitCost: number;
  totalCost: number;
  vendors: string[];
  /** Paid to the vendors and still due, from the purchase batches (same rule as the material card); null when no batch tracks payment */
  paid: number | null;
  due: number | null;
}

// Specs are part of a material's identity (grade/size/brand), so they're folded
// into the grouping key in a stable, order-independent form.
export const buildSpecsKey = (specs: any): string => {
  if (!specs || typeof specs !== 'object' || Object.keys(specs).length === 0) return '';
  return Object.keys(specs)
    .sort()
    .filter(k => specs[k] !== null && specs[k] !== undefined && specs[k] !== '')
    .map(k => `${k}:${specs[k]}`)
    .join('|');
};

// API caps `limit` at 5000 server-side. One page covers most projects; larger ones
// are loaded page by page (utils/materialPaging.ts), never cut off.
const REPORT_LIMIT = 5000;

type MaterialListPath = '/api/material' | '/api/material-usage';

/**
 * Every item of a material list, all pages, one copy each. Throws IncompleteListError
 * (show it with a retry button) rather than returning part of the list.
 * Shared by details.tsx and every report, so they all see the same list.
 */
export const fetchAllMaterialPages = async (
  path: MaterialListPath,
  params: Record<string, string | number>
): Promise<any[]> => {
  const listKey = path === '/api/material' ? 'MaterialAvailable' : 'MaterialUsed';
  const label = path === '/api/material' ? 'Available materials' : 'Used materials';
  return loadAllPages(async (page) => {
    const query = Object.entries({ ...params, page, limit: REPORT_LIMIT })
      .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
      .join('&');
    const res = await fetch(`${domain}${path}?${query}`, { method: 'GET', headers: { ...getAuthHeaders() } });
    if (!res.ok) throw new Error(`${label} API failed: ${res.status}`);
    return readPage(await res.json(), listKey);
  });
};

/**
 * Loads a project's material stock records: what is still available and what has
 * been used. This is the source of truth for the Cost Summary's material totals,
 * so every material report should start from it.
 */
export const fetchMaterialRecords = async (
  projectId: string,
  clientId: string
): Promise<{ availableList: any[]; usedList: any[] }> => {
  if (!clientId || !projectId) throw new Error('Missing project or client information');
  const params = { projectId, clientId, sortBy: 'createdAt', sortOrder: 'desc' };
  const [availableList, usedList] = await Promise.all([
    fetchAllMaterialPages('/api/material', params),
    fetchAllMaterialPages('/api/material-usage', params),
  ]);
  return { availableList, usedList };
};

// Cost of a material record: quantity × rate, totalCost only when there is no rate.
// The logic lives in materialCost.ts (no imports, tested with Node's test runner).
export const resolveMaterialCost = materialCost;

// Grouping key shared by every material report: name + unit + specs
export const materialGroupKey = (name: string, unit: string, specs: any) =>
  `${name}-${unit}-${buildSpecsKey(specs)}`;

/**
 * Loads every available and used material for a project and groups them by
 * name + unit + specs for the material stock report, including each material's
 * vendors (from the material records and the project's "imported" activity log).
 *
 * Uses fetch rather than apiClient: the activity endpoint returns the project's
 * whole log unpaginated, which can outlast apiClient's 15s timeout.
 */
export const fetchMaterialStockRows = async (projectId: string, clientId: string): Promise<MaterialStockRow[]> =>
  (await fetchMaterialStockReport(projectId, clientId)).rows;

/** The stock rows, and the material used for each work ("Not selected" when no work was chosen). Same numbers as the rows. */
export const fetchMaterialStockReport = async (projectId: string, clientId: string): Promise<{ rows: MaterialStockRow[]; workUsage: WorkUsageLine[] }> => {
  const { availableList, usedList } = await fetchMaterialRecords(projectId, clientId);

  const grouped: { [key: string]: { name: string; unit: string; specs: Record<string, any>; currentlyAvailable: number; totalUsed: number; importedCost: number; vendors: Set<string>; batches: any[] } } = {};
  const getGroup = (entryName: string, entryUnit: string, entrySpecs: any) => {
    const key = materialGroupKey(entryName, entryUnit, entrySpecs);
    if (!grouped[key]) {
      grouped[key] = { name: entryName, unit: entryUnit, specs: entrySpecs || {}, currentlyAvailable: 0, totalUsed: 0, importedCost: 0, vendors: new Set(), batches: [] };
    }
    return grouped[key];
  };

  const addVendor = (group: { vendors: Set<string> }, vendor: any) => {
    const v = typeof vendor === 'string' ? vendor.trim() : '';
    if (v) group.vendors.add(v);
  };

  const resolveCost = resolveMaterialCost;

  availableList.forEach((m) => {
    const qty = Number(m.qnt || 0);
    const group = getGroup(m.name, m.unit, m.specs);
    group.currentlyAvailable += qty;
    group.batches.push(m);
    group.importedCost += resolveCost(m, qty);
    addVendor(group, m.contractor_name);
  });
  usedList.forEach((m) => {
    const qty = Number(m.qnt || 0);
    const group = getGroup(m.name, m.unit, m.specs);
    group.totalUsed += qty;
    group.importedCost += resolveCost(m, qty);
    addVendor(group, m.contractor_name);
  });

  // Vendors are also read from the "imported" activity log, which keeps every
  // purchase's vendor even after its stock record has been fully used.
  try {
    const activityRes = await fetch(
      `${domain}/api/materialActivity?projectId=${projectId}&activity=imported&clientId=${clientId}&limit=${REPORT_LIMIT}`,
      { method: 'GET', headers: { ...getAuthHeaders() } }
    );
    if (activityRes.ok) {
      const activityData = await activityRes.json();
      const activities: any[] = activityData.data?.activities || activityData.activities || [];
      const groups = Object.values(grouped);
      activities.forEach((act) => {
        (act.materials || []).forEach((m: any) => {
          const exact = grouped[`${m.name}-${m.unit}-${buildSpecsKey(m.specs)}`];
          // Fall back to name + unit when the activity's specs were saved differently.
          const targets = exact ? [exact] : groups.filter(g => g.name === m.name && g.unit === m.unit);
          targets.forEach(g => addVendor(g, m.contractor_name || act.contractor_name));
        });
      });
    }
  } catch {
    // non-fatal — vendors from the material records are still shown
  }

  const rows = Object.values(grouped).map(group => {
    const totalImported = group.currentlyAvailable + group.totalUsed;
    const pay = groupPayment(group.batches);
    return {
      name: group.name,
      unit: group.unit,
      specs: group.specs,
      totalImported,
      totalUsed: group.totalUsed,
      currentlyAvailable: group.currentlyAvailable,
      perUnitCost: totalImported > 0 ? group.importedCost / totalImported : 0,
      totalCost: group.importedCost,
      vendors: Array.from(group.vendors),
      paid: pay.tracked ? pay.paid : null,
      due: pay.tracked ? pay.due : null,
    };
  });

  const usage = workUsage(usedList.map((m) => ({ name: m.name, unit: m.unit, qnt: Number(m.qnt || 0), cost: resolveCost(m, Number(m.qnt || 0)), work: m.work })));
  return { rows, workUsage: usage };
};
