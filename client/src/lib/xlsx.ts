import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { APP, shareFile } from './native';

export type Cell = string | number | null;
const xml = (s: string) => new DOMParser().parseFromString(s, 'application/xml');
const all = (n: Document | Element, tag: string) => [...n.getElementsByTagNameNS('*', tag)];

/** The first sheet of an Excel file, or a CSV, as rows of text. */
export async function readSheet(file: File): Promise<string[][]> {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return readText(new TextDecoder().decode(bytes));
    const zip = unzipSync(bytes, { filter: (f) => /sharedStrings|worksheets\/sheet/.test(f.name) });
    const strings = zip['xl/sharedStrings.xml'] ? all(xml(strFromU8(zip['xl/sharedStrings.xml'])), 'si').map((si) => all(si, 't').map((x) => x.textContent).join('')) : [];
    const first = Object.keys(zip).filter((n) => /worksheets\/sheet\d+\.xml$/.test(n)).sort((a, b) => Number(a.match(/\d+/)) - Number(b.match(/\d+/)))[0];
    if (!first) return [];
    return all(xml(strFromU8(zip[first])), 'row').map((row) => {
        const out: string[] = [];
        for (const c of all(row, 'c')) {
            const col = [...(c.getAttribute('r') ?? '').replace(/\d/g, '')].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1;
            const v = all(c, 'v')[0]?.textContent ?? '';
            const text = c.getAttribute('t') === 's' ? strings[Number(v)] ?? '' : c.getAttribute('t') === 'inlineStr' ? all(c, 't').map((x) => x.textContent).join('') : /E/i.test(v) ? String(Number(v)) : v;
            out[col < 0 ? out.length : col] = text.trim();
        }
        return Array.from(out, (x) => x ?? '');
    }).filter((r) => r.some(Boolean));
}

/** Rows copied from Excel (tabs) or a CSV with commas or semicolons. */
export function readText(text: string): string[][] {
    const clean = text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
    const by = clean.includes('\t') ? '\t' : (clean.split('\n')[0].match(/;/g)?.length ?? 0) > (clean.split('\n')[0].match(/,/g)?.length ?? 0) ? ';' : ',';
    const rows: string[][] = [[]];
    let cell = '';
    let quoted = false;
    for (let i = 0; i <= clean.length; i++) {
        const c = clean[i];
        if (quoted) { if (c === '"' && clean[i + 1] === '"') { cell += '"'; i++; } else if (c === '"' || c === undefined) quoted = false; else cell += c; if (c !== undefined) continue; }
        if (c === '"' && cell === '') quoted = true;
        else if (c === by || c === '\n' || c === undefined) { rows.at(-1)!.push(cell.trim()); cell = ''; if (c === '\n') rows.push([]); }
        else cell += c;
    }
    return rows.filter((r) => r.some(Boolean));
}

const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const letter = (n: number): string => (n >= 26 ? letter(Math.floor(n / 26) - 1) : '') + String.fromCharCode(65 + (n % 26));

/** An Excel file with one sheet. Numbers stay numbers, so the shop can add them up. The first row is bold. */
export function writeSheet(name: string, rows: Cell[][]): Blob {
    const body = rows.map((r, y) => `<row r="${y + 1}">${r.map((v, x) => { const at = `r="${letter(x)}${y + 1}"${y === 0 ? ' s="1"' : ''}`; return v === null || v === '' ? '' : typeof v === 'number' ? `<c ${at}><v>${v}</v></c>` : `<c ${at} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`; }).join('')}</row>`).join('');
    const wide = rows[0]?.map((_, x) => `<col min="${x + 1}" max="${x + 1}" width="${Math.min(44, Math.max(10, ...rows.slice(0, 200).map((r) => String(r[x] ?? '').length + 2)))}" customWidth="1"/>`).join('') ?? '';
    const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const files: Record<string, string> = {
        '[Content_Types].xml': `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
        '_rels/.rels': `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
        'xl/workbook.xml': `${head}<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="${esc(name.replace(/[[\]*?:/\\]/g, ' ').slice(0, 31))}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
        'xl/_rels/workbook.xml.rels': `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${rel}/styles" Target="styles.xml"/></Relationships>`,
        'xl/styles.xml': `${head}<styleSheet xmlns="${main}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf fontId="0" xfId="0"/><xf fontId="1" applyFont="1" xfId="0"/></cellXfs></styleSheet>`,
        'xl/worksheets/sheet1.xml': `${head}<worksheet xmlns="${main}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${wide}</cols><sheetData>${body}</sheetData></worksheet>`,
    };
    return new Blob([zipSync(Object.fromEntries(Object.entries(files).map(([n, s]) => [n, strToU8(s)]))) as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

export function saveFile(blob: Blob, name: string) {
    if (APP) { void shareFile(blob, name, name); return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/** The same rows as text. A leading = + - @ in a name would run as a formula in Excel, so such text gets a quote in front. */
export function writeCsv(rows: Cell[][]): Blob {
    const cell = (v: Cell) => { const s = v === null ? '' : typeof v === 'string' && /^[=+\-@\t]/.test(v) ? `'${v}` : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    return new Blob(['\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
}
export const saveTable = (name: string, rows: Cell[][], as: 'xlsx' | 'csv' = 'xlsx') => saveFile(as === 'csv' ? writeCsv(rows) : writeSheet(name, rows), `${name}.${as}`);
