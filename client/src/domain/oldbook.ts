import { latin, parseTaka } from './format';
import { phone880 } from './share';

export interface OldRow { name: string; phone: string; address: string; due: number | null }

/** Finds out which column of somebody's own list is the name, the mobile and the due. */
export function oldBook(rows: string[][]): OldRow[] {
    const width = Math.max(0, ...rows.map((r) => r.length));
    const cols = Array.from({ length: width }, (_, i) => rows.map((r) => r[i] ?? ''));
    const share = (c: string[], ok: (s: string) => boolean) => { const full = c.filter(Boolean); return full.length ? full.filter(ok).length / full.length : 0; };
    const isPhone = (s: string) => phone880(s) !== null || phone880('0' + latin(s)) !== null;   // Excel eats the first 0
    const isMoney = (s: string) => parseTaka(s) !== null && !isPhone(s);
    const best = (ok: (s: string) => boolean, skip: number[]) => cols.map((c, i) => [skip.includes(i) ? 0 : share(c, ok), i]).filter(([v]) => v >= 0.4).sort((a, b) => b[0] - a[0] || b[1] - a[1])[0]?.[1] ?? -1;
    const phone = best(isPhone, []);
    // A serial number in front is money-like too: the due is the last such column.
    const money = cols.map((c, i) => (i !== phone && share(c, isMoney) >= 0.5 ? i : -1)).filter((i) => i >= 0).at(-1) ?? -1;
    const words = cols.map((c, i) => (i !== phone && i !== money && share(c, (s) => !isMoney(s)) >= 0.5 && c.some(Boolean) ? i : -1)).filter((i) => i >= 0);
    return rows.map((r) => ({ name: r[words[0]] ?? '', phone: phone < 0 ? '' : latin(r[phone] ?? '').replace(/^1(?=[3-9]\d{8}$)/, '01'), address: r[words[1]] ?? '', due: money < 0 ? null : parseTaka(r[money] ?? '') }))
        .filter((r, i) => r.name && !(i === 0 && ((money >= 0 && r.due === null && !!rows[0][money]) || (phone >= 0 && !!r.phone && !isPhone(r.phone)))));
}
