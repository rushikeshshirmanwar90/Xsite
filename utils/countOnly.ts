// Labor logged by a contractor whose contract has works is attendance only: the money comes from
// approved work bills. The server decides (contractorLabor.ts in the API); this mirrors it for the screens.

type Contract = { contractType: string; workItems?: unknown[] };

/** `contracts`: the contractor's contracts on the project. Custom contract types log under "Other Works". */
export function isCountOnly(category: string, contracts: Contract[]): boolean {
  const hasWorks = (c: Contract) => (c.workItems?.length ?? 0) > 0;
  const wanted = category.toLowerCase();
  const named = contracts.filter((c) => c.contractType.toLowerCase() === wanted);
  const custom = wanted === 'other works' ? contracts.filter(hasWorks) : [];
  const relevant = named.length ? named : custom.length ? custom : contracts;
  return relevant.length > 0 && relevant.every(hasWorks);
}

export const showsAmount = (entry: { totalCost?: number; amountHidden?: boolean }) =>
  !entry.amountHidden && (entry.totalCost ?? 0) > 0;
