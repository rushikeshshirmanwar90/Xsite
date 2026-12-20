// Who the company owes on the Vendors tab: shops on Xsite and other vendors. Amounts in paise.

export interface OwedRow {
  key: string;
  name: string;
  shop: boolean;
  due: number;
  overdue: number;
  href: string;
}

export function owedList(
  shops: { vendorId: string; shopName: string; due: number }[],
  payees: { id: string; name: string; vendorId?: string; balance: { due: number }; overdue: number }[]
): { rows: OwedRow[]; total: number } {
  const rows: OwedRow[] = [
    ...shops.map((s) => ({ key: `s-${s.vendorId}`, name: s.shopName, shop: true, due: s.due, overdue: 0, href: `/supplier/${s.vendorId}` })),
    // A payee that is a shop is already listed above
    ...payees.filter((p) => !p.vendorId).map((p) => ({ key: `p-${p.id}`, name: p.name, shop: false, due: p.balance.due, overdue: p.overdue, href: `/payee/${p.id}` })),
  ]
    .filter((r) => r.due > 0)
    .sort((a, b) => b.due - a.due);
  return { rows, total: rows.reduce((sum, r) => sum + r.due, 0) };
}
