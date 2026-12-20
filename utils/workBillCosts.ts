// Approved work bills as cost lines (GET /api/contractor/costs), for Insights and the reports. Amounts in rupees.

export interface WorkBillCost {
  _id: string;
  contractId: string;
  /** The contractor's name */
  type: string;
  category: string;
  works: string;
  totalCost: number;
  /** null: several sections or none, so it belongs to the whole project */
  sectionId: string | null;
  date: string;
}

export const costTotal = (costs: WorkBillCost[]) => Math.round(costs.reduce((sum, c) => sum + c.totalCost, 0) * 100) / 100;

/** The bills of these section ids; `wholeProject` adds those that belong to no single section */
export const costsInSections = (costs: WorkBillCost[], ids: string[], wholeProject: boolean) =>
  costs.filter((c) => (c.sectionId ? ids.includes(c.sectionId) : wholeProject));

/** What none of these sections took */
export const costsNotIn = (costs: WorkBillCost[], ids: string[]) => costs.filter((c) => !c.sectionId || !ids.includes(c.sectionId));

export const costsOfContract = (costs: WorkBillCost[], contractId: string) => costs.filter((c) => c.contractId === contractId);

export const costLines = (costs: WorkBillCost[]) =>
  costs.map((c) => `${c.type} (${c.works}): ₹${c.totalCost.toLocaleString('en-IN')}`).join('\n');

export const WORK_BILLS_MISSING = 'Work bills could not be loaded, so the totals leave them out.';
