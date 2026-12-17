import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import { Project } from '@/types/project';
import { getClientId } from '@/functions/clientId';
import { domain } from '@/lib/domain';
import { getAuthHeaders } from '@/utils/axiosConfig';
import { fetchMaterialRecords, materialGroupKey, resolveMaterialCost } from '@/utils/materialStockReport';
import { workUsage, type WorkUsageLine } from '@/utils/costNumbers';

/**
 * Minimal, dependency-free .xlsx writer.
 * An .xlsx file is a zip of a few XML parts; we store them uncompressed, which every
 * spreadsheet app (Excel, Google Sheets, Numbers, WPS) opens without complaint.
 */

// A clickable cell: `url` opens a web page (e.g. a bill photo),
// `location` jumps to a place in the workbook (e.g. "'Project x'!A1")
export interface ExcelLink {
    text: string;
    url?: string;
    location?: string;
}

export type ExcelCell = string | number | ExcelLink | null | undefined;

export interface ExcelColumn {
    header: string;
    width?: number; // in characters
    format?: 'text' | 'money' | 'percent' | 'number';
}

const isLink = (value: ExcelCell): value is ExcelLink => typeof value === 'object' && value !== null;

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// ---------- zip (store only) ----------

const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        table[n] = c >>> 0;
    }
    return table;
})();

const crc32 = (bytes: Uint8Array) => {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
};

const utf8 = (text: string) => new TextEncoder().encode(text);

const zipStore = (files: { name: string; data: Uint8Array }[]) => {
    const chunks: Uint8Array[] = [];
    const central: Uint8Array[] = [];
    let offset = 0;

    for (const file of files) {
        const name = utf8(file.name);
        const crc = crc32(file.data);
        const size = file.data.length;

        const local = new Uint8Array(30 + name.length);
        const lv = new DataView(local.buffer);
        lv.setUint32(0, 0x04034b50, true); // local file header signature
        lv.setUint16(4, 20, true); // version needed
        lv.setUint16(6, 0x0800, true); // UTF-8 names
        lv.setUint16(8, 0, true); // method: store
        lv.setUint16(10, 0, true); // mod time
        lv.setUint16(12, 0x21, true); // mod date (1980-01-01)
        lv.setUint32(14, crc, true);
        lv.setUint32(18, size, true);
        lv.setUint32(22, size, true);
        lv.setUint16(26, name.length, true);
        lv.setUint16(28, 0, true);
        local.set(name, 30);

        const entry = new Uint8Array(46 + name.length);
        const cv = new DataView(entry.buffer);
        cv.setUint32(0, 0x02014b50, true); // central directory signature
        cv.setUint16(4, 20, true);
        cv.setUint16(6, 20, true);
        cv.setUint16(8, 0x0800, true);
        cv.setUint16(10, 0, true);
        cv.setUint16(12, 0, true);
        cv.setUint16(14, 0x21, true);
        cv.setUint32(16, crc, true);
        cv.setUint32(20, size, true);
        cv.setUint32(24, size, true);
        cv.setUint16(28, name.length, true);
        cv.setUint32(42, offset, true); // local header offset
        entry.set(name, 46);

        chunks.push(local, file.data);
        central.push(entry);
        offset += local.length + size;
    }

    const centralSize = central.reduce((sum, c) => sum + c.length, 0);
    const end = new Uint8Array(22);
    const ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true); // end of central directory signature
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);

    const all = [...chunks, ...central, end];
    const out = new Uint8Array(all.reduce((sum, c) => sum + c.length, 0));
    let pos = 0;
    for (const c of all) {
        out.set(c, pos);
        pos += c.length;
    }
    return out;
};

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

const toBase64 = (bytes: Uint8Array) => {
    let out = '';
    for (let i = 0; i < bytes.length; i += 3) {
        const a = bytes[i];
        const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
        const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
        out += BASE64[a >> 2] + BASE64[((a & 3) << 4) | (b >> 4)];
        out += i + 1 < bytes.length ? BASE64[((b & 15) << 2) | (c >> 6)] : '=';
        out += i + 2 < bytes.length ? BASE64[c & 63] : '=';
    }
    return out;
};

// ---------- spreadsheet XML ----------

const escapeXml = (value: string) =>
    value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        // Strip control characters Excel refuses to open
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

const columnLetter = (index: number) => {
    let n = index + 1;
    let letters = '';
    while (n > 0) {
        const rem = (n - 1) % 26;
        letters = String.fromCharCode(65 + rem) + letters;
        n = Math.floor((n - 1) / 26);
    }
    return letters;
};

// Style indexes into cellXfs below
const STYLE = {
    text: 0, header: 1, money: 2, percent: 3, totalText: 4, totalMoney: 5, totalPercent: 6,
    link: 7, number: 8, totalNumber: 9,
};

const STYLES_XML =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<numFmts count="3"><numFmt numFmtId="164" formatCode="&quot;₹&quot;#,##,##0.00"/><numFmt numFmtId="165" formatCode="0.0%"/>' +
    '<numFmt numFmtId="166" formatCode="#,##,##0.##"/></numFmts>' +
    '<fonts count="4"><font><sz val="11"/><name val="Calibri"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>' +
    '<font><b/><sz val="11"/><name val="Calibri"/></font>' +
    '<font><u/><sz val="11"/><color rgb="FF295E94"/><name val="Calibri"/></font></fonts>' +
    '<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FF3A78B5"/><bgColor indexed="64"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFDCEEFF"/><bgColor indexed="64"/></patternFill></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="10">' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>' +
    '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
    '<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
    '<xf numFmtId="0" fontId="2" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1"/>' +
    '<xf numFmtId="164" fontId="2" fillId="3" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/>' +
    '<xf numFmtId="165" fontId="2" fillId="3" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/>' +
    '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
    '<xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
    '<xf numFmtId="166" fontId="2" fillId="3" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/>' +
    '</cellXfs>' +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    '</styleSheet>';

const buildCell = (ref: string, value: ExcelCell, style: number) => {
    if (value === null || value === undefined || value === '') return `<c r="${ref}" s="${style}"/>`;
    if (typeof value === 'number') {
        return isFinite(value) ? `<c r="${ref}" s="${style}"><v>${value}</v></c>` : `<c r="${ref}" s="${style}"/>`;
    }
    const text = isLink(value) ? value.text : String(value);
    return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(text)}</t></is></c>`;
};


export interface ExcelSheet {
    name: string;
    columns: ExcelColumn[];
    rows: ExcelCell[][];
    totals?: ExcelCell[];
}

// Builds one worksheet. Returns its XML, its relationships part (only needed when it
// links to web pages) and the range its filter covers (for the workbook's defined names).
const buildSheetXml = ({ columns, rows, totals }: ExcelSheet) => {
    const cols = columns
        .map((col, i) => `<col min="${i + 1}" max="${i + 1}" width="${col.width ?? 16}" customWidth="1"/>`)
        .join('');

    const bodyStyle = (col: ExcelColumn) =>
        col.format === 'money' ? STYLE.money
            : col.format === 'percent' ? STYLE.percent
                : col.format === 'number' ? STYLE.number
                    : STYLE.text;
    const totalStyle = (col: ExcelColumn) =>
        col.format === 'money' ? STYLE.totalMoney
            : col.format === 'percent' ? STYLE.totalPercent
                : col.format === 'number' ? STYLE.totalNumber
                    : STYLE.totalText;

    const links: { ref: string; link: ExcelLink }[] = [];

    const header = `<row r="1">${columns
        .map((col, i) => buildCell(`${columnLetter(i)}1`, col.header, STYLE.header))
        .join('')}</row>`;

    const body = rows
        .map((row, r) => {
            const rowNum = r + 2;
            return `<row r="${rowNum}">${columns
                .map((col, c) => {
                    const ref = `${columnLetter(c)}${rowNum}`;
                    const value = row[c];
                    if (isLink(value)) {
                        links.push({ ref, link: value });
                        return buildCell(ref, value, STYLE.link);
                    }
                    return buildCell(ref, value, bodyStyle(col));
                })
                .join('')}</row>`;
        })
        .join('');

    const totalRowNum = rows.length + 2;
    const totalRow = totals
        ? `<row r="${totalRowNum}">${columns
              .map((col, c) => buildCell(`${columnLetter(c)}${totalRowNum}`, totals[c], totalStyle(col)))
              .join('')}</row>`
        : '';

    // Filter dropdowns on the header, covering the data rows but not the totals row
    const lastCol = columnLetter(columns.length - 1);
    const filterRef = rows.length > 0 ? `A1:${lastCol}${rows.length + 1}` : null;
    const autoFilter = filterRef ? `<autoFilter ref="${filterRef}"/>` : '';

    // Web links point at the sheet's relationships part; in-workbook links don't need one
    const external: string[] = [];
    const hyperlinks = links.length > 0
        ? `<hyperlinks>${links
              .map(({ ref, link }) => {
                  if (link.url) {
                      external.push(link.url);
                      return `<hyperlink ref="${ref}" r:id="rId${external.length}"/>`;
                  }
                  return `<hyperlink ref="${ref}" location="${escapeXml(link.location || '')}" display="${escapeXml(link.text)}"/>`;
              })
              .join('')}</hyperlinks>`
        : '';

    const sheetXml =
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        // Keep the header row visible while scrolling
        '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
        `<cols>${cols}</cols>` +
        `<sheetData>${header}${body}${totalRow}</sheetData>` +
        autoFilter +
        hyperlinks +
        '</worksheet>';

    const relsXml = external.length > 0
        ? '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          external
              .map((url, i) =>
                  `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${escapeXml(url)}" TargetMode="External"/>`)
              .join('') +
          '</Relationships>'
        : null;

    return { sheetXml, relsXml, filterRef };
};

/**
 * Makes names Excel accepts as tab names: max 31 chars, none of : \ / ? * [ ],
 * no leading/trailing apostrophe, not "History" (reserved), and unique ignoring case.
 * Already-valid unique names come back unchanged, so it is safe to run twice.
 */
const toSheetNames = (names: string[]) => {
    const used = new Set<string>(['history']);
    return names.map(raw => {
        const base = (raw || '')
            .replace(/[:\\/?*[\]]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .replace(/^'+|'+$/g, '')
            .slice(0, 31)
            .trim() || 'Sheet';
        let name = base;
        for (let n = 2; used.has(name.toLowerCase()); n++) {
            const suffix = ` (${n})`;
            name = `${base.slice(0, 31 - suffix.length).trim()}${suffix}`;
        }
        used.add(name.toLowerCase());
        return name;
    });
};

// "'Project x'!A1" — the reference a link uses to jump to a tab
const sheetRef = (sheetName: string, cell = 'A1') => `'${sheetName.replace(/'/g, "''")}'!${cell}`;

const absoluteRange = (range: string) => range.replace(/([A-Z]+)(\d+)/g, '$$$1$$$2');

/** Builds an .xlsx workbook with one tab per sheet, in the order given. */
export const buildXlsx = (sheets: ExcelSheet[]) => {
    const names = toSheetNames(sheets.map(s => s.name));
    const built = sheets.map(buildSheetXml);

    // Excel keeps each tab's filter range as a hidden defined name
    const definedNames = built
        .map((b, i) => b.filterRef
            ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${escapeXml(sheetRef(names[i], absoluteRange(b.filterRef)))}</definedName>`
            : '')
        .join('');

    const files = [
        {
            name: '[Content_Types].xml',
            xml:
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
                '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
                '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
                '<Default Extension="xml" ContentType="application/xml"/>' +
                '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
                built
                    .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
                    .join('') +
                '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
                '</Types>',
        },
        {
            name: '_rels/.rels',
            xml:
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
                '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
                '</Relationships>',
        },
        {
            name: 'xl/workbook.xml',
            xml:
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
                '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
                `<sheets>${names
                    .map((name, i) => `<sheet name="${escapeXml(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
                    .join('')}</sheets>` +
                (definedNames ? `<definedNames>${definedNames}</definedNames>` : '') +
                '</workbook>',
        },
        {
            name: 'xl/_rels/workbook.xml.rels',
            xml:
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
                built
                    .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
                    .join('') +
                `<Relationship Id="rId${built.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
                '</Relationships>',
        },
        { name: 'xl/styles.xml', xml: STYLES_XML },
        ...built.flatMap((b, i) => [
            { name: `xl/worksheets/sheet${i + 1}.xml`, xml: b.sheetXml },
            ...(b.relsXml ? [{ name: `xl/worksheets/_rels/sheet${i + 1}.xml.rels`, xml: b.relsXml }] : []),
        ]),
    ];

    return zipStore(files.map(f => ({ name: f.name, data: utf8(f.xml) })));
};

/** Writes the workbook to the device and opens the share sheet (or downloads it on web). */
export const shareXlsx = async (fileName: string, bytes: Uint8Array) => {
    const name = fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`;

    if (Platform.OS === 'web') {
        const blob = new Blob([bytes as BlobPart], { type: XLSX_MIME });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = name;
        link.click();
        URL.revokeObjectURL(url);
        return;
    }

    const file = new File(Paths.document, name);
    if (file.exists) file.delete();
    file.create();
    file.writeSync(toBase64(bytes), { encoding: 'base64' });

    if (!(await Sharing.isAvailableAsync())) {
        throw new Error('Sharing is not available on this device');
    }

    await Sharing.shareAsync(file.uri, {
        mimeType: XLSX_MIME,
        dialogTitle: 'Save or share Excel file',
        UTI: 'org.openxmlformats.spreadsheetml.sheet',
    });
};

// ---------- material purchases ----------

const formatDate = (value?: string) => {
    if (!value) return '';
    const date = new Date(value);
    return isNaN(date.getTime())
        ? ''
        : date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

const fileSafe = (value: string) => value.replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '');

const todayStamp = () => new Date().toISOString().slice(0, 10);

const PAYMENT_LABEL: Record<string, string> = { full: 'Paid', partial: 'Partly paid', unpaid: 'Unpaid' };

const formatSpecs = (specs: unknown) => {
    if (!specs || typeof specs !== 'object') return '';
    return Object.entries(specs as Record<string, unknown>)
        .filter(([, v]) => v !== null && v !== undefined && v !== '')
        .map(([k, v]) => `${k}: ${v}`)
        .join(', ');
};

const billUrls = (bills: unknown): string[] =>
    Array.isArray(bills)
        ? bills.map((b: any) => (typeof b?.url === 'string' ? b.url.trim() : '')).filter(Boolean)
        : [];

// Ongoing first, then A–Z, matching the home list
const sortProjects = (projects: Project[]) =>
    [...projects].sort((a, b) => {
        if (!!a.isCompleted !== !!b.isCompleted) return a.isCompleted ? 1 : -1;
        return (a.name || '').localeCompare(b.name || '');
    });

// Runs `fn` over `items` with at most `limit` requests in flight, keeping the input order
const mapWithLimit = async <T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>) => {
    const results: R[] = new Array(items.length);
    let next = 0;
    const worker = async () => {
        while (next < items.length) {
            const i = next++;
            results[i] = await fn(items[i]);
        }
    };
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
    return results;
};


const unique = (values: string[]) => Array.from(new Set(values));

const roundQty = (n: number) => Math.round(n * 10000) / 10000;

const toTime = (value: unknown) => {
    const time = new Date(value as any).getTime();
    return isNaN(time) ? NaN : time;
};

interface MaterialRow {
    time: number;
    date: string;
    name: string;
    specs: string;
    section: string;
    qty: number | null;
    unit: string;
    rate: number | null;
    amount: number;
    vendor: string;
    billingDate: string;
    payment: string;
    paid: number | null;
    addedBy: string;
    bills: string[];
    note: string; // explains rows that aren't a logged purchase
}

interface ProjectMaterials {
    rows: MaterialRow[];
    materialCount: number; // distinct materials — the count the Cost Summary shows
    totalAmount: number; // matches the Cost Summary's material total
    workUsage: WorkUsageLine[]; // material used for each work: the PDF's table, same numbers
}

// The project's purchase log. Uses fetch rather than apiClient: the log comes back
// unpaginated and can outlast apiClient's 15s timeout on big projects.
const fetchImportedActivities = async (projectId: string, clientId: string): Promise<any[]> => {
    const query = `projectId=${encodeURIComponent(projectId)}&clientId=${encodeURIComponent(clientId)}&activity=imported`;
    const res = await fetch(`${domain}/api/materialActivity?${query}`, { method: 'GET', headers: { ...getAuthHeaders() } });
    if (!res.ok) throw new Error(`Material activity API failed: ${res.status}`);
    const data = await res.json();
    return data?.data?.activities || data?.activities || [];
};

// One row for a purchase from the log
const purchaseRow = (act: any, m: any, batchBills: string[]): MaterialRow => {
    const qty = Number(m.qnt) || 0;
    const amount = m.totalCost != null ? Number(m.totalCost) || 0 : (Number(m.perUnitCost) || 0) * qty;
    const rate = m.perUnitCost != null ? Number(m.perUnitCost) || 0 : qty > 0 ? amount / qty : 0;
    const dateValue = m.addedAt || act.date;
    const ownBills = billUrls(m.billImages);
    const time = toTime(dateValue);

    return {
        time: isNaN(time) ? 0 : time,
        date: formatDate(dateValue),
        name: m.name || 'Material',
        specs: formatSpecs(m.specs),
        section: [act.sectionName, act.miniSectionName].filter(Boolean).join(' › '),
        qty,
        unit: m.unit || '',
        rate,
        amount,
        vendor: (m.contractor_name || act.contractor_name || '').trim(),
        billingDate: formatDate(m.billingDate),
        payment: PAYMENT_LABEL[m.paymentStatus] || '',
        paid: m.amountPaid != null && m.paymentStatus ? Number(m.amountPaid) || 0 : null,
        addedBy: act.user?.fullName || '',
        // One bill normally covers the whole batch, so fall back to the batch's bills
        bills: ownBills.length > 0 ? ownBills : batchBills,
        note: '',
    };
};

/**
 * Every material in a project, with purchase details, adding up to the Cost Summary.
 *
 * The Cost Summary counts the project's stock records (available + used), so that is
 * the starting point here too. The purchase log adds the per-purchase detail (vendor,
 * billing date, bill photos, payment), but it doesn't cover everything — stock
 * transferred in from another project, or added before purchases were logged, has no
 * entry. So each material's logged purchases are compared with its stock records and
 * any difference gets its own row, keeping every material and the totals in line with
 * the Cost Summary.
 */
const loadProjectMaterials = async (project: Project, fallbackClientId?: string | null): Promise<ProjectMaterials> => {
    if (!project._id) throw new Error('Project has no id');

    const clientId =
        (typeof project.clientId === 'string' && project.clientId) || fallbackClientId || (await getClientId());
    if (!clientId) throw new Error('No client id');

    const [{ availableList, usedList }, activities] = await Promise.all([
        fetchMaterialRecords(project._id, clientId),
        fetchImportedActivities(project._id, clientId),
    ]);

    // 1. Materials exactly as the Cost Summary groups them
    interface Group {
        name: string;
        unit: string;
        specs: Record<string, any>;
        qty: number;
        cost: number;
        firstTime: number;
        stock: any[]; // available records — the only ones that carry vendor/bill details
        purchases: MaterialRow[];
    }
    const groups = new Map<string, Group>();
    const addRecord = (m: any, inStock: boolean) => {
        const qty = Number(m.qnt || 0);
        const key = materialGroupKey(m.name, m.unit, m.specs);
        let group = groups.get(key);
        if (!group) {
            group = { name: m.name, unit: m.unit, specs: m.specs || {}, qty: 0, cost: 0, firstTime: Infinity, stock: [], purchases: [] };
            groups.set(key, group);
        }
        group.qty += qty;
        group.cost += resolveMaterialCost(m, qty);
        const time = toTime(m.addedAt || m.createdAt);
        if (!isNaN(time)) group.firstTime = Math.min(group.firstTime, time);
        if (inStock) group.stock.push(m);
    };
    availableList.forEach(m => addRecord(m, true));
    usedList.forEach(m => addRecord(m, false));

    // 2. Put each logged purchase under its material. When the log saved the specs
    // differently, fall back to name + unit, but only if that points at one material.
    // Purchases of materials no longer in the project (deleted, or moved away) are left
    // out, as they are in the Cost Summary.
    const groupList = Array.from(groups.values());
    activities.forEach(act => {
        const batchBills = billUrls(act.billImages);
        (act.materials || []).forEach((m: any) => {
            let group = groups.get(materialGroupKey(m.name, m.unit, m.specs));
            if (!group) {
                const sameName = groupList.filter(g => g.name === m.name && g.unit === m.unit);
                if (sameName.length === 1) group = sameName[0];
            }
            if (group) group.purchases.push(purchaseRow(act, m, batchBills));
        });
    });

    // 3. Reconcile each material's purchases with its stock records
    const rows: MaterialRow[] = [];
    groupList
        .sort((a, b) => b.cost - a.cost) // same order as the Cost Summary
        .forEach(group => {
            const purchases = group.purchases.sort((a, b) => a.time - b.time);
            rows.push(...purchases);

            const qtyGap = roundQty(group.qty - purchases.reduce((sum, p) => sum + (p.qty || 0), 0));
            const costGap = group.cost - purchases.reduce((sum, p) => sum + p.amount, 0);
            if (Math.abs(qtyGap) < 0.0001 && Math.abs(costGap) < 0.01) return;

            const base = {
                name: group.name,
                specs: formatSpecs(group.specs),
                section: '',
                unit: group.unit,
                payment: '',
                paid: null,
                addedBy: '',
            };

            if (qtyGap > 0) {
                // Stock with no purchase entry; its vendor and bill come from the stock record
                const knownBills = new Set(purchases.flatMap(p => p.bills));
                const firstTime = isFinite(group.firstTime) ? group.firstTime : 0;
                rows.push({
                    ...base,
                    time: firstTime,
                    date: firstTime ? formatDate(new Date(firstTime).toISOString()) : '',
                    qty: qtyGap,
                    rate: costGap / qtyGap,
                    amount: costGap,
                    vendor: unique(group.stock.map(s => (s.contractor_name || '').trim()).filter(Boolean)).join(', '),
                    billingDate: formatDate(group.stock.find(s => s.billingDate)?.billingDate),
                    bills: unique(group.stock.flatMap(s => billUrls(s.billImages))).filter(url => !knownBills.has(url)),
                    note: purchases.length > 0
                        ? 'Extra stock with no purchase entry (e.g. transferred in)'
                        : 'No purchase entry (e.g. transferred in, or added before purchases were logged)',
                });
            } else {
                // The log has more than the stock records hold now
                rows.push({
                    ...base,
                    time: Infinity,
                    date: '',
                    qty: qtyGap !== 0 ? qtyGap : null,
                    rate: null,
                    amount: costGap,
                    vendor: '',
                    billingDate: '',
                    bills: [],
                    note: 'Adjustment to match current stock (transferred out, removed or edited after purchase)',
                });
            }
        });

    return {
        rows,
        materialCount: groups.size,
        totalAmount: rows.reduce((sum, r) => sum + r.amount, 0),
        workUsage: workUsage(usedList.map((m: any) => ({ name: m.name, unit: m.unit, qnt: Number(m.qnt || 0), cost: resolveMaterialCost(m, Number(m.qnt || 0)), work: m.work }))),
    };
};

/**
 * The "Bill Photos" tab. A purchase can carry up to 5 bill photos (e.g. a two-page
 * bill), but a cell holds only one link, so purchases with several photos list each
 * one here and the materials tab keeps a single Bill Image column that jumps here.
 */
interface BillPhotoTab {
    name: string;
    withProject: boolean; // the all-projects workbook says which project each photo is from
    rows: ExcelCell[][];
}

const createBillPhotoTab = (name: string, withProject: boolean): BillPhotoTab => ({ name, withProject, rows: [] });

const buildBillPhotoSheet = (tab: BillPhotoTab): ExcelSheet => ({
    name: tab.name,
    columns: [
        ...(tab.withProject ? [{ header: 'Project', width: 24 }] : []),
        { header: 'S.No', width: 6 },
        { header: 'Material', width: 24 },
        { header: 'Vendor Name', width: 22 },
        { header: 'Billing Date', width: 14 },
        { header: 'Photo', width: 9 },
        { header: 'Bill Image', width: 14 },
    ],
    rows: tab.rows,
});

/**
 * One tab of materials. With no rows, `message` fills the first row instead,
 * so the tab still exists and says why it is empty. `projectName` labels this
 * project's photos on the Bill Photos tab (the tab name may be shortened).
 */
const buildMaterialsSheet = (
    name: string,
    materialRows: MaterialRow[],
    billPhotos: BillPhotoTab,
    { message, projectName }: { message?: string; projectName?: string } = {}
): ExcelSheet => {
    const hasNotes = materialRows.some(r => r.note);

    // One photo opens directly; several jump to that purchase's photos on the Bill Photos tab
    const billCell = (r: MaterialRow, sNo: number, isPurchase: boolean): ExcelCell => {
        if (r.bills.length === 1) return { text: 'View bill', url: r.bills[0] };
        if (r.bills.length > 1) {
            const firstRow = billPhotos.rows.length + 2; // row 1 is the header
            r.bills.forEach((url, i) => {
                billPhotos.rows.push([
                    ...(billPhotos.withProject ? [projectName || name] : []),
                    // Links back to the purchase's row (row 1 is the header)
                    { text: String(sNo), location: sheetRef(name, `A${sNo + 1}`) },
                    r.name,
                    r.vendor || '—',
                    r.billingDate || '—',
                    `${i + 1} of ${r.bills.length}`,
                    { text: 'View bill', url },
                ]);
            });
            return { text: `View ${r.bills.length} bills`, location: sheetRef(billPhotos.name, `A${firstRow}`) };
        }
        return isPurchase ? 'Not available' : '';
    };

    const columns: ExcelColumn[] = [
        { header: 'S.No', width: 6, format: 'number' },
        { header: 'Purchase Date', width: 14 },
        { header: 'Material', width: 24 },
        { header: 'Specs', width: 22 },
        { header: 'Section', width: 18 },
        { header: 'Quantity', width: 10, format: 'number' },
        { header: 'Unit', width: 8 },
        { header: 'Rate', width: 13, format: 'money' },
        { header: 'Amount', width: 15, format: 'money' },
        { header: 'Vendor Name', width: 22 },
        { header: 'Billing Date', width: 14 },
        { header: 'Payment', width: 12 },
        { header: 'Amount Paid', width: 15, format: 'money' },
        { header: 'Balance', width: 15, format: 'money' },
        { header: 'Added By', width: 18 },
        { header: 'Bill Image', width: 14 },
        // Only when some row needs explaining
        ...(hasNotes ? [{ header: 'Note', width: 48 }] : []),
    ];

    if (materialRows.length === 0) {
        return { name, columns, rows: [['', message || 'No materials added to this project yet']] };
    }

    let totalAmount = 0;
    let totalPaid = 0;
    let totalBalance = 0; // only rows with a payment recorded, so it matches the rows above
    let anyPaymentRecorded = false;

    const rows: ExcelCell[][] = materialRows.map((r, index) => {
        totalAmount += r.amount;
        if (r.paid !== null) {
            anyPaymentRecorded = true;
            totalPaid += r.paid;
            totalBalance += r.amount - r.paid;
        }
        // Rows that aren't a logged purchase have no vendor/bill to report as missing
        const isPurchase = !r.note;
        return [
            index + 1,
            r.date,
            r.name,
            r.specs,
            r.section,
            r.qty,
            r.unit,
            r.rate,
            r.amount,
            r.vendor || (isPurchase ? '—' : ''),
            r.billingDate || (isPurchase ? '—' : ''),
            r.payment,
            r.paid,
            r.paid !== null ? r.amount - r.paid : null,
            r.addedBy,
            billCell(r, index + 1, isPurchase),
            ...(hasNotes ? [r.note] : []),
        ];
    });

    const totals: ExcelCell[] = [
        '', `Total (${rows.length} row${rows.length === 1 ? '' : 's'})`, '', '', '', '', '', '',
        totalAmount,
        '', '', '',
        anyPaymentRecorded ? totalPaid : null,
        anyPaymentRecorded ? totalBalance : null,
        '',
        '',
        ...(hasNotes ? [''] : []),
    ];

    return { name, columns, rows, totals };
};

/** "Used for Work": the material used for each work, "Not selected" last (Step 20) */
const buildWorkUsageSheet = (name: string, lines: WorkUsageLine[]): ExcelSheet => ({
    name,
    columns: [
        { header: 'Work', width: 26 },
        { header: 'Material', width: 24 },
        { header: 'Quantity', width: 12, format: 'number' },
        { header: 'Unit', width: 10 },
        { header: 'Cost', width: 15, format: 'money' },
    ],
    rows: lines.map(l => [l.work, l.material, l.qty, l.unit, l.cost]),
    totals: ['Total', '', '', '', lines.reduce((sum, l) => sum + l.cost, 0)],
});

/**
 * Builds and shares an Excel file of every material in one project.
 * Returns the number of rows exported (0 means nothing was shared).
 */
export const exportProjectMaterialsToExcel = async (project: Project) => {
    const { rows, workUsage: usage } = await loadProjectMaterials(project);
    if (rows.length === 0) return 0;

    const [materialsName, billPhotosName, usageName] = toSheetNames(['Materials', 'Bill Photos', 'Used for Work']);
    const billPhotos = createBillPhotoTab(billPhotosName, false);
    const materials = buildMaterialsSheet(materialsName, rows, billPhotos);

    // The Bill Photos tab only appears when some purchase has more than one photo; Used for Work when something was used
    const sheets = [materials, ...(billPhotos.rows.length > 0 ? [buildBillPhotoSheet(billPhotos)] : []), ...(usage.length > 0 ? [buildWorkUsageSheet(usageName, usage)] : [])];
    const bytes = buildXlsx(sheets);
    await shareXlsx(`${fileSafe(project.name) || 'Project'}_Materials_${todayStamp()}.xlsx`, bytes);
    return rows.length;
};

/**
 * Builds and shares one workbook for all the given projects: a Summary tab
 * (budget, spent and material cost per project, each name linking to its tab),
 * then one tab per project with every material in it.
 *
 * A project whose materials can't be loaded still gets a tab saying so; its name is
 * returned in `failedProjects`. Throws only if no project could be loaded at all.
 */
export const exportAllProjectsToExcel = async (projects: Project[], companyName?: string) => {
    const sorted = sortProjects(projects.filter(p => !!p._id));
    const clientId = await getClientId();

    const results = await mapWithLimit(sorted, 4, async project => {
        try {
            return { project, materials: await loadProjectMaterials(project, clientId), failed: false };
        } catch (err) {
            console.warn(`Could not load materials for ${project.name}:`, err);
            const empty: ProjectMaterials = { rows: [], materialCount: 0, totalAmount: 0, workUsage: [] };
            return { project, materials: empty, failed: true };
        }
    });

    if (results.length > 0 && results.every(r => r.failed)) {
        throw new Error('Could not load materials for any project');
    }

    // Summary first, Bill Photos last; tab names are fixed now so links can point at them
    const tabNames = toSheetNames(['Summary', ...results.map(r => r.project.name), 'Bill Photos']);
    const summaryName = tabNames[0];
    const projectTabNames = tabNames.slice(1, -1);
    const billPhotos = createBillPhotoTab(tabNames[tabNames.length - 1], true);

    let totalBudget = 0;
    let totalSpent = 0;
    let totalMaterials = 0;
    let totalMaterialCost = 0;

    const summaryRows: ExcelCell[][] = results.map((r, i) => {
        const budget = r.project.budget || 0;
        const spent = r.project.spent || 0;
        totalBudget += budget;
        totalSpent += spent;
        totalMaterials += r.materials.materialCount;
        totalMaterialCost += r.materials.totalAmount;
        return [
            { text: r.project.name || projectTabNames[i], location: sheetRef(projectTabNames[i]) },
            r.project.address,
            r.project.isCompleted ? 'Completed' : 'Ongoing',
            budget,
            spent,
            budget - spent,
            budget > 0 ? spent / budget : null,
            r.failed ? "Couldn't load" : r.materials.materialCount,
            r.failed ? null : r.materials.totalAmount,
        ];
    });

    const summary: ExcelSheet = {
        name: summaryName,
        columns: [
            { header: 'Project', width: 28 },
            { header: 'Address', width: 32 },
            { header: 'Status', width: 12 },
            { header: 'Budget', width: 16, format: 'money' },
            { header: 'Spent', width: 16, format: 'money' },
            { header: 'Remaining', width: 16, format: 'money' },
            { header: 'Budget Used', width: 13, format: 'percent' },
            { header: 'Materials', width: 11, format: 'number' },
            { header: 'Material Cost', width: 16, format: 'money' },
        ],
        rows: summaryRows,
        totals: [
            `Total (${results.length} project${results.length === 1 ? '' : 's'})`,
            '', '',
            totalBudget,
            totalSpent,
            totalBudget - totalSpent,
            totalBudget > 0 ? totalSpent / totalBudget : null,
            totalMaterials,
            totalMaterialCost,
        ],
    };

    const projectSheets = results.map((r, i) =>
        buildMaterialsSheet(projectTabNames[i], r.materials.rows, billPhotos, {
            projectName: r.project.name,
            message: r.failed
                ? "Couldn't load this project's materials. Please check your connection and export again."
                : undefined,
        }));

    // The Bill Photos tab only appears when some purchase has more than one photo
    const sheets = [summary, ...projectSheets, ...(billPhotos.rows.length > 0 ? [buildBillPhotoSheet(billPhotos)] : [])];

    const prefix = fileSafe(companyName && companyName !== 'Company Name' ? companyName : '') || 'All_Projects';
    const bytes = buildXlsx(sheets);
    await shareXlsx(`${prefix}_Materials_${todayStamp()}.xlsx`, bytes);

    return { failedProjects: results.filter(r => r.failed).map(r => r.project.name) };
};
