// Every payment on a partnership should say who paid it: the shared pool, or a named partner (payments plan, Step 20).
// No imports, so Node's test runner can run it.

interface Entry {
  _id: string;
  kind?: string;
  status?: string;
  paidFrom?: string;
  partnerId?: string;
}

/** Active payments with no payer: "from a partner" without the partner, or no source at all */
export const paymentsWithoutPayer = <T extends Entry>(list: T[]): T[] =>
  list.filter((t) => t.kind === 'payment' && t.status !== 'void' && !(t.paidFrom === 'pool' || (t.paidFrom === 'partner' && !!t.partnerId)));
