import * as Sharing from 'expo-sharing';
import { buildXlsx, shareXlsx, type ExcelColumn } from '@/utils/excelExport';
import { printPdfToFile } from '@/utils/printPdf';
import { exportRowsOf, moneyText, type ExportTable, type PayeeRow, type PaymentRow, type PaymentsTab } from '@/utils/payments';

// PDF and Excel of the Payments screen (payments plan, Step 13), through the same report code
// the other reports use: expo-print for the PDF, the built-in .xlsx writer for Excel.

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const isMoney = (header: string) => header.includes('(₹)');

const cell = (value: string | number, header: string) =>
    typeof value === 'number' && isMoney(header) ? moneyText(Math.round(value * 100)) : String(value);

const htmlOf = (table: ExportTable, subtitle: string) => `
<html><head><meta charset="utf-8"/><style>
  body { font-family: -apple-system, Roboto, Arial, sans-serif; color: #14202E; padding: 24px; }
  h1 { font-size: 20px; margin: 0 0 4px; } p { margin: 0 0 16px; color: #5A6675; font-size: 12px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th { text-align: left; background: #EEF2F6; padding: 6px 8px; } td { padding: 6px 8px; border-bottom: 1px solid #DFE5EC; }
  td.n, th.n { text-align: right; } .total { font-weight: 700; }
</style></head><body>
<h1>${escapeHtml(table.title)}</h1><p>${escapeHtml(subtitle)}</p>
<table><tr>${table.header.map((h) => `<th class="${isMoney(h) ? 'n' : ''}">${escapeHtml(h)}</th>`).join('')}</tr>
${table.rows.map((r) => `<tr>${r.map((v, i) => `<td class="${isMoney(table.header[i]) ? 'n' : ''}">${escapeHtml(cell(v, table.header[i]))}</td>`).join('')}</tr>`).join('')}
<tr class="total"><td colspan="${Math.max(1, table.header.length - 1)}">${escapeHtml(table.totalLabel)}</td><td class="n">${escapeHtml(moneyText(Math.round(table.total * 100)))}</td></tr>
</table></body></html>`;

/** `subtitle` says which site and dates the list covers, so the file explains itself */
export const exportPayments = async (
    format: 'pdf' | 'xlsx',
    tab: PaymentsTab,
    items: (PaymentRow | PayeeRow)[],
    subtitle: string
): Promise<number> => {
    const table = exportRowsOf(tab, items);
    if (table.rows.length === 0) return 0;
    const stamp = new Date().toISOString().slice(0, 10);
    const base = `payments-${tab}-${stamp}`;

    if (format === 'xlsx') {
        const columns: ExcelColumn[] = table.header.map((header, i) => ({ header, width: i === 0 ? 18 : 16, format: isMoney(header) ? 'money' : 'text' }));
        const totalAt = table.header.findIndex((h) => h.startsWith('Amount') || h.startsWith('Due'));
        const totals = table.header.map((_, i) => (i === 0 ? table.totalLabel : i === totalAt ? table.total : ''));
        await shareXlsx(base, buildXlsx([{ name: table.title, columns, rows: table.rows, totals }]));
        return table.rows.length;
    }

    const uri = await printPdfToFile(htmlOf(table, subtitle), `${base}.pdf`);
    if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device');
    await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: table.title });
    return table.rows.length;
};
