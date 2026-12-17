// What a signed-in user may see and do on a contractor's contract. No imports,
// so Node's test runner can run contractAccess.test.mjs on it (payments plan, D2).
//
// The server decides (payments plan, D4) and, from group A on, says so on each
// contract: `amountsHidden` and `canManage`. With an older server the app works
// it out from the user instead, and a missing amount is treated as hidden.

export interface ContractRow {
  totalAmount?: unknown;
  amountsHidden?: unknown;
  canManage?: unknown;
  staffId?: unknown;
}

export interface ContractUser {
  /** Owner or company admin */
  isAdmin: boolean;
  /** Active partner on this contract's site */
  isPartnerOnProject: boolean;
  permissions?: unknown;
  /** The signed-in staff member's id, if staff */
  staffId?: string | null;
}

const idOf = (value: unknown): string => {
  if (value && typeof value === 'object' && '_id' in (value as Record<string, unknown>)) {
    return String((value as Record<string, unknown>)._id);
  }
  return value === null || value === undefined ? '' : String(value);
};

/** No amounts for this contract: other staff see names and work type only */
export const contractAmountsHidden = (c: ContractRow | null | undefined): boolean =>
  !c || c.amountsHidden === true || c.totalAmount === undefined || c.totalAmount === null;

/** May add contracts on this site (owner, admin, partner here, or manageContractors) */
export const mayManageContracts = (u: ContractUser): boolean =>
  u.isAdmin ||
  u.isPartnerOnProject ||
  (Array.isArray(u.permissions) && u.permissions.includes('manageContractors'));

/** May change, pay or delete this contract. Never one's own. */
export const canManageContract = (c: ContractRow | null | undefined, u: ContractUser): boolean => {
  if (!c) return false;
  if (typeof c.canManage === 'boolean') return c.canManage;
  if (u.staffId && idOf(c.staffId) === String(u.staffId)) return false;
  return mayManageContracts(u);
};

/** The amount as text, or null when amounts are hidden: show nothing then, never ₹0 */
export const contractAmountText = (
  c: ContractRow | null | undefined,
  value: unknown,
  format: (n: number) => string
): string | null => {
  if (contractAmountsHidden(c)) return null;
  const n = Number(value);
  return format(Number.isFinite(n) ? n : 0);
};
