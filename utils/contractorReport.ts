import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

// Contractor report PDF: one page section per contractor with their contract
// total, paid amount and payments grouped by day. Used from Project Sections
// (picked contractors) and the Reports page (every contractor on a project).

export const contractorDisplayName = (c: any) => {
  const s = c.staffId;
  if (!s) return 'Contractor';
  if (typeof s === 'string') return s;
  return [s.firstName, s.lastName].filter(Boolean).join(' ') || 'Contractor';
};

const fmtCurrency = (v: number) => `₹${v.toLocaleString('en-IN')}`;

const fmtDateRpt = (d: string) => {
  try { return new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' }); } catch { return d; }
};

const paise = (v: number) => `₹${(v / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const num = (v: number) => v.toLocaleString('en-IN', { maximumFractionDigits: 2 });

/** The works of a contract (Step 17): each with its quantity done, the rate and the amount. Amounts on the record are paise. */
export const worksTableHTML = (c: any) => {
  const works = (c.workItems || []).filter((w: any) => w.isActive !== false);
  if (!works.length) return '';
  const rows = works.map((w: any) => {
    const fixed = w.unit === 'fixed';
    const done = fixed ? `${paise(w.billedQty || 0)} of ${paise(w.amount)}` : `${num(w.billedQty || 0)} of ${num(w.qty)} ${w.unit}`;
    return `<tr><td style="padding:8px;border:1px solid #e2e8f0;font-size:12px;">${w.name}</td><td style="padding:8px;border:1px solid #e2e8f0;font-size:12px;">${done}</td><td style="padding:8px;border:1px solid #e2e8f0;font-size:12px;text-align:right;">${fixed ? 'Fixed' : `${paise(w.rate)} / ${w.unit}`}</td><td style="padding:8px;border:1px solid #e2e8f0;font-size:12px;text-align:right;font-weight:600;">${paise(w.amount)}</td></tr>`;
  }).join('');
  return `<div class="section-title">Works and Rates</div><table><thead><tr><th>Work</th><th>Billed</th><th style="text-align:right;">Rate</th><th style="text-align:right;">Amount</th></tr></thead><tbody>${rows}</tbody></table>`;
};

const paymentRowsHTML = (payments: any[]) => {
  if (!payments?.length) return '';
  const byDate: Record<string, any[]> = {};
  payments.forEach(p => { const k = new Date(p.paymentDate).toDateString(); (byDate[k] = byDate[k] || []).push(p); });
  return Object.entries(byDate).sort(([a], [b]) => new Date(a).getTime() - new Date(b).getTime()).map(([date, ps]) => {
    const dayTotal = ps.reduce((s, p) => s + p.amount, 0);
    return `<tr style="background:#059669;"><td colspan="3" style="padding:10px;color:white;font-weight:600;font-size:13px;">💰 ${fmtDateRpt(date)} — Paid: ${fmtCurrency(dayTotal)}</td></tr>`
      + ps.map(p => `<tr style="background:#f0fdf4;"><td style="padding:8px;border:1px solid #e2e8f0;font-size:12px;"><span style="background:#dcfce7;color:#166534;padding:2px 6px;border-radius:4px;font-size:10px;font-weight:600;">${(p.paymentType || 'payment').toUpperCase()}</span></td><td style="padding:8px;border:1px solid #e2e8f0;font-size:12px;">${p.notes || 'Payment recorded'}</td><td style="padding:8px;border:1px solid #e2e8f0;text-align:right;font-weight:600;color:#059669;font-size:12px;">${fmtCurrency(p.amount)}</td></tr>`).join('');
  }).join('');
};

export const buildContractorReportHTML = (selected: any[], projectName: string) => {
  const now = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' } as any);
  const totalAmount = selected.reduce((s, c) => s + (c.totalAmount || 0), 0);
  const totalPaid = selected.reduce((s, c) => s + (c.totalPaid || 0), 0);
  const css = `body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;margin:0;padding:20px;background:#fff;color:#1e293b;line-height:1.4;}table{width:100%;border-collapse:collapse;margin-bottom:16px;background:white;box-shadow:0 1px 3px rgba(0,0,0,0.1);}th{background:#374151;color:white;padding:10px 12px;text-align:left;font-weight:600;font-size:12px;text-transform:uppercase;letter-spacing:0.5px;}td{padding:10px;border:1px solid #e2e8f0;font-size:13px;}.no-data{text-align:center;padding:30px;color:#64748b;font-style:italic;background:#f8fafc;border-radius:8px;border:1px solid #e2e8f0;margin-bottom:16px;}.section-title{font-size:15px;font-weight:700;color:#1e293b;margin:20px 0 10px 0;padding:10px 14px;background:#f1f5f9;border-left:4px solid #3A78B5;border-radius:4px;}.summary-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:12px;margin-bottom:16px;}.summary-card{background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px;text-align:center;}.summary-card h3{margin:0 0 6px 0;font-size:11px;color:#64748b;font-weight:600;text-transform:uppercase;}.summary-card p{margin:0;font-size:16px;font-weight:700;color:#1e293b;}.footer{margin-top:40px;padding:16px;background:#f8fafc;border-radius:8px;text-align:center;font-size:12px;color:#64748b;}`;
  const sections = selected.map(c => {
    const staffName = contractorDisplayName(c);
    const contractName = c.contractType || 'Contract';
    return `<div style="margin-bottom:36px;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
      <div style="background:#3A78B5;padding:16px 20px;color:white;">
        <div style="font-size:18px;font-weight:700;">${contractName}</div>
        <div style="font-size:13px;opacity:0.85;margin-top:3px;">${staffName}</div>
      </div>
      <div style="padding:16px 20px;">
        <div class="summary-grid"><div class="summary-card"><h3>Total Amount</h3><p>${fmtCurrency(c.totalAmount || 0)}</p></div><div class="summary-card"><h3>Paid Amount</h3><p style="color:#059669;">${fmtCurrency(c.totalPaid || 0)}</p></div></div>
        ${worksTableHTML(c)}
        <div class="section-title">Transaction Details</div>
        ${(c.payments || []).length ? `<table><thead><tr><th>Type</th><th>Notes</th><th style="text-align:right;">Amount</th></tr></thead><tbody>${paymentRowsHTML(c.payments)}</tbody></table>` : '<div class="no-data">No transactions recorded.</div>'}
      </div></div>`;
  }).join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Contractor Report</title><style>${css}.main-header{text-align:center;margin-bottom:24px;padding:20px;background:#3A78B5;color:white;border-radius:12px;}.main-header h1{margin:0 0 6px 0;font-size:24px;font-weight:700;}.main-header p{margin:3px 0;font-size:13px;opacity:0.9;}</style></head><body>
    <div class="main-header"><h1>Contractor Report</h1><p><strong>${projectName}</strong></p><p>${selected.length} Contractor${selected.length !== 1 ? 's' : ''} selected</p><p>Generated: ${now}</p></div>
    ${selected.length > 1 ? `<div style="margin-bottom:24px;"><h2 style="font-size:16px;font-weight:700;margin-bottom:12px;">Project Summary</h2><div class="summary-grid"><div class="summary-card"><h3>Total Amount</h3><p>${fmtCurrency(totalAmount)}</p></div><div class="summary-card"><h3>Paid Amount</h3><p style="color:#059669;">${fmtCurrency(totalPaid)}</p></div></div></div>` : ''}
    ${sections}
    <div class="footer"><p><strong>Construction Management System</strong></p><p>Generated: ${new Date().toISOString()}</p></div>
  </body></html>`;
};

/** Builds the PDF and opens the share sheet (or says where it was saved). */
export const shareContractorReport = async (contractors: any[], projectName: string) => {
  const html = buildContractorReportHTML(contractors, projectName);
  const { uri } = await Print.printToFileAsync({ html, base64: false });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: `Contractor Report — ${projectName}`, UTI: 'com.adobe.pdf' });
    return null;
  }
  return uri;
};
