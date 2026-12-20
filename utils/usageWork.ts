// What work a material usage is for (payments plan, Step 19). Pure logic, no imports, so it can be tested alone.

export const OTHER_MAX = 60;

/** One work from GET /api/contractor/works: names only, never a rate or an amount */
export interface WorkChoice {
  contractId: string;
  workItemId?: string;
  name?: string;
  contractorName?: string;
}

/** What the user picked on the work step */
export type WorkPick = { kind: 'contract'; choice: WorkChoice } | { kind: 'other'; name: string } | null | undefined;

/** What the server takes (it fills in the names itself) */
export type WorkInput = { type: 'contract'; contractId: string; workItemId?: string } | { type: 'other'; name: string };

export const cleanOther = (v: string): string => v.trim().replace(/\s+/g, ' ').slice(0, OTHER_MAX).trim();

/** "plaster" and "Plaster " are one work */
export const workKey = (v: string): string => cleanOther(v).toLowerCase();

export const sameChoice = (a: WorkChoice | null | undefined, b: WorkChoice | null | undefined): boolean =>
  !!a && !!b && a.contractId === b.contractId && (a.workItemId ?? '') === (b.workItemId ?? '');

/** Tapping the chosen work again clears it */
export const toggleChoice = (current: WorkChoice | null, next: WorkChoice): WorkChoice | null => (sameChoice(current, next) ? null : next);

export const workInput = (pick: WorkPick): WorkInput | undefined => {
  if (!pick) return undefined;
  if (pick.kind === 'contract') {
    return { type: 'contract', contractId: pick.choice.contractId, ...(pick.choice.workItemId ? { workItemId: pick.choice.workItemId } : {}) };
  }
  const name = cleanOther(pick.name);
  return name ? { type: 'other', name } : undefined;
};

/** Works typed earlier on this project, once each, that start with what is typed now (not the exact same) */
export const suggestOther = (past: string[], typed: string, limit = 5): string[] => {
  const seen = new Set<string>();
  const out: string[] = [];
  const t = workKey(typed);
  for (const raw of past) {
    const name = cleanOther(raw || '');
    const k = workKey(name);
    if (!name || seen.has(k)) continue;
    seen.add(k);
    if (t && (!k.startsWith(t) || k === t)) continue;
    out.push(name);
    if (out.length >= limit) break;
  }
  return out;
};

export interface UsageLine {
  materialId: string;
  quantity: number;
  work?: WorkInput;
}

/** A section is saved under more than one id (the route's, and the one its work areas point at); ask for all of them */
export const sectionAliases = (sectionId: string, areas: Array<{ sectionId?: string; mainSectionDetails?: { sectionId?: string } }>): string[] =>
  [...new Set([sectionId, ...areas.flatMap((a) => [a.mainSectionDetails?.sectionId, a.sectionId])].filter((id): id is string => !!id))];

/** One work for all the materials, or a different one for each. A usage with no work carries no `work` at all (old servers) */
export const usagesWithWork = <T extends { materialId: string }>(
  usages: T[],
  s: { mode: 'all' | 'each'; all: WorkPick; each: Record<string, WorkPick> }
): Array<T & { work?: WorkInput }> =>
  usages.map((u) => {
    const input = workInput(s.mode === 'each' && u.materialId in s.each ? s.each[u.materialId] : s.all);
    return input ? { ...u, work: input } : u;
  });

/** "Used for" on the material popup: quantity by work, the usage with no work as "Not selected" */
export const usedForRows = (used: Array<{ qnt: number; unit: string; work?: { name?: string } | null }>): Array<{ label: string; qty: number; unit: string }> => {
  const rows = new Map<string, { label: string; qty: number; unit: string; none: boolean }>();
  for (const u of used) {
    const name = u.work?.name ? cleanOther(u.work.name) : '';
    const key = `${name ? workKey(name) : '\u0000'}|${u.unit}`;
    const row = rows.get(key) ?? { label: name || 'Not selected', qty: 0, unit: u.unit, none: !name };
    row.qty += Number(u.qnt) || 0;
    rows.set(key, row);
  }
  return [...rows.values()]
    .sort((a, b) => Number(a.none) - Number(b.none))
    .map(({ label, qty, unit }) => ({ label, qty: Math.round(qty * 100) / 100, unit }));
};
