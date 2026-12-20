// What the contractor-work screens in Insights show (GET /api/analytics/work-costs). No imports, so Node's
// test runner can run it. The server does all the adding up; amounts are whole paise, except attendance entries,
// which are as saved (rupees).

export interface MaterialLine { name: string; unit: string; qty: number; cost: number }

export interface RestCosts {
  total: number;
  noWork: { total: number; materials: MaterialLine[] };
  stock: number;
  equipment: number;
  otherCost: number;
  labour: number;
}

/** The list: one row for each work a contractor has on the project */
export interface WorkList {
  total: number;
  works: { key: string; name: string; contractors: string[]; material: number; contractorCost: number; teamLabour: number; total: number }[];
  rest: RestCosts;
}

export interface AttendanceEntry {
  _id: string;
  type: string;
  category: string;
  skillLevel?: 'skilled' | 'unskilled' | 'na';
  count: number;
  perLaborCost: number;
  totalCost: number;
  miniSectionId?: string;
  miniSectionName?: string;
  description?: string;
  addedAt: string | null;
  /** A head count only (the contract has rates) */
  amountHidden: boolean;
}

export interface WorkBillLine {
  id: string;
  date: string | null;
  status: 'waiting' | 'approved' | 'paid' | 'rejected';
  /** Brought over from before work bills: its money is already in the labor logged earlier */
  opening: boolean;
  amount: number;
  discount: number;
  due: number;
  items: { name: string; amount: number }[];
}

export interface WorkContractor {
  contractId: string;
  name: string;
  hasRates: boolean;
  contract: number;
  /** null: a contract without rates has no bills */
  approved: number | null;
  paid: number;
  due: number;
  waiting: number;
  advance: number;
  labour: number;
  cost: number;
  bills: WorkBillLine[];
  payments: { date: string | null; amount: number; type: string }[];
  attendance: AttendanceEntry[];
}

export interface WorkDetail {
  key: string;
  name: string;
  material: number;
  contractorCost: number;
  teamLabour: number;
  total: number;
  materials: (MaterialLine & { uses: { date: string | null; area: string | null; item: string | null; qty: number; cost: number }[] })[];
  contractors: WorkContractor[];
  teamAttendance: AttendanceEntry[];
}

export const rupees = (paise: number): string => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export const dayLabel = (iso: string | null): string =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'No date';

/** The lines of "Not in any work" */
export const restRows = (rest: RestCosts) =>
  [
    { key: 'noWork', name: 'Material with no contractor work', value: rest.noWork.total },
    { key: 'stock', name: 'Unused stock', value: rest.stock },
    { key: 'equipment', name: 'Equipment', value: rest.equipment },
    { key: 'otherCost', name: 'Other costs', value: rest.otherCost },
    { key: 'labour', name: 'Other labour', value: rest.labour },
  ].filter((r) => r.value > 0);

/** Attendance entries by day, the latest first: the same days as the Labor screen (the day each was added) */
export const attendanceDays = <T extends { addedAt: string | null }>(entries: T[]) => {
  const days = new Map<string, { date: string; label: string; time: number; entries: T[] }>();
  for (const e of entries) {
    const time = e.addedAt ? new Date(e.addedAt).getTime() : 0;
    const date = new Date(time).toDateString();
    const day = days.get(date) ?? { date, label: dayLabel(e.addedAt), time, entries: [] };
    day.entries.push(e);
    days.set(date, day);
  }
  return [...days.values()].sort((a, b) => b.time - a.time).map(({ date, label, entries: list }) => ({ date, label, entries: list }));
};

/** The project's cost cards: all used material, all labor (contractor bills too), then the rest. They add up to the total. */
export const projectSummary = ({ works, rest }: WorkList) => ({
  material: works.reduce((s, w) => s + w.material, rest.noWork.total),
  labour: works.reduce((s, w) => s + w.contractorCost + w.teamLabour, rest.labour),
  stock: rest.stock,
  equipment: rest.equipment,
  otherCost: rest.otherCost,
});
