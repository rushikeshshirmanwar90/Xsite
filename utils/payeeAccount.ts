// Display rules for the vendor account screen and the vendor lists (payments plan, Step 14).
// No imports, so Node's test runner can run payeeAccount.test.mjs on it directly.

const rupees = (paise: number): string => {
  const abs = Math.abs(Math.round(paise));
  const whole = Math.floor(abs / 100);
  const rest = abs % 100;
  const digits = String(whole);
  const head = digits.slice(0, -3);
  const grouped = (head ? head.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' : '') + digits.slice(-3);
  return `${paise < 0 ? '-' : ''}₹${grouped}${rest ? `.${String(rest).padStart(2, '0')}` : ''}`;
};

/** A shop on Xsite opens its shop screen (orders, connection); any other vendor opens the account */
export const payeeHref = (p: { id: string; vendorId?: string | null }): string =>
  p.vendorId ? `/supplier/${p.vendorId}` : `/payee/${p.id}`;

const digitsOf = (phone: string | null | undefined): string => String(phone ?? '').replace(/\D/g, '');

export const telUrl = (phone: string | null | undefined): string | null => {
  const d = digitsOf(phone);
  return d.length >= 6 ? `tel:${d}` : null;
};

/** WhatsApp wants the country code: a 10 digit number gets India's 91 */
export const whatsappUrl = (phone: string | null | undefined): string | null => {
  let d = digitsOf(phone);
  if (d.length === 10) d = `91${d}`;
  else if (d.length === 11 && d.startsWith('0')) d = `91${d.slice(1)}`;
  return d.length >= 11 ? `https://wa.me/${d}` : null;
};

/** The UPI app opens with the amount filled in; the person still confirms it there */
export const upiPayUrl = (upiId: string | null | undefined, name: string, amountPaise: number): string | null => {
  if (!upiId || !upiId.trim() || !(amountPaise > 0)) return null;
  return `upi://pay?pa=${encodeURIComponent(upiId.trim())}&pn=${encodeURIComponent(name)}&am=${(amountPaise / 100).toFixed(2)}&cu=INR`;
};

export interface MaterialBought {
  name: string;
  unit?: string;
  qty: number;
  amount: number;
}
export const materialLine = (m: MaterialBought): string => `${m.name} · ${m.qty}${m.unit ? ` ${m.unit}` : ''}`;

interface Named {
  id: string;
  name: string;
  vendorId?: string | null;
}

/** Vendors this one can be joined into: not itself, and not a shop that is on Xsite */
export const mergeChoices = <T extends Named>(list: T[], selfId: string, query: string): T[] => {
  const q = query.trim().toLowerCase();
  return list.filter((p) => p.id !== selfId && !p.vendorId && (!q || p.name.toLowerCase().includes(q)));
};

/** The add-material vendor chooser: what matches the typed text, and whether "add this as new" is offered */
export const vendorChoices = <T extends Named>(list: T[], typed: string): { matches: T[]; canAdd: boolean } => {
  const q = typed.trim().toLowerCase();
  if (!q) return { matches: list, canAdd: false };
  return {
    matches: list.filter((p) => p.name.toLowerCase().includes(q)),
    canAdd: !list.some((p) => p.name.trim().toLowerCase() === q),
  };
};

const esc = (s: unknown): string =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export interface StatementInput {
  name: string;
  phone?: string;
  balance: { billed: number; paid: number; due: number };
  bills: { date: string; label: string; site?: string; total: number; due: number }[];
  payments: { date: string; method: string; amount: number; note?: string }[];
  dateText: string;
}

/** The account statement to share with the vendor: what was billed, what was paid, what is still due */
export const statementHtml = (s: StatementInput): string => {
  const billRows = s.bills
    .map((b) => `<tr><td>${esc(b.date)}</td><td>${esc(b.label)}</td><td>${esc(b.site)}</td><td class="n">${rupees(b.total)}</td><td class="n">${rupees(b.due)}</td></tr>`)
    .join('');
  const payRows = s.payments
    .map((p) => `<tr><td>${esc(p.date)}</td><td>${esc(p.method)}</td><td>${esc(p.note)}</td><td class="n">${rupees(p.amount)}</td></tr>`)
    .join('');
  return `<html><head><meta charset="utf-8"/><style>
body{font-family:-apple-system,Helvetica,Arial,sans-serif;color:#111;padding:24px}
h1{font-size:20px;margin:0}h2{font-size:14px;margin:22px 0 6px}
table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #ddd;padding:6px;text-align:left}
th{background:#f3f4f6}.n{text-align:right}.muted{color:#555;font-size:12px}
.total{font-size:16px;font-weight:700;margin-top:10px}
</style></head><body>
<h1>Account statement: ${esc(s.name)}</h1>
<div class="muted">${s.phone ? `${esc(s.phone)} · ` : ''}As on ${esc(s.dateText)}</div>
<div class="total">Billed ${rupees(s.balance.billed)} · Paid ${rupees(s.balance.paid)} · Due ${rupees(s.balance.due)}</div>
<h2>Bills</h2>
<table><tr><th>Date</th><th>Bill</th><th>Site</th><th class="n">Amount</th><th class="n">Due</th></tr>${billRows || '<tr><td colspan="5">No bills</td></tr>'}</table>
<h2>Payments</h2>
<table><tr><th>Date</th><th>How</th><th>Note</th><th class="n">Amount</th></tr>${payRows || '<tr><td colspan="4">No payments</td></tr>'}</table>
</body></html>`;
};
