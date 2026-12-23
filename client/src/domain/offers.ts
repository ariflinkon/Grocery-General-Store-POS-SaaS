import { lineTotal, mulDiv, share } from './calc';

/** The same as app/Domain/Offers.php; both are tested against resources/shared/offer-vectors.json. */
export interface OfferRule {
    bp?: number; product_ids?: number[]; category?: string; min_qty?: number; off?: number; per?: number;
    items?: { product_id: number; qty: number }[]; price?: number; max?: number; product_id?: number; qty?: number; free_product_id?: number; free_qty?: number;
}
export type OfferKind = 'bundle' | 'free' | 'less' | 'percent';
export interface RunningOffer { id: number; kind: OfferKind; rule: OfferRule }
export interface OfferLine { product_id: number; category: string | null; qty: number; price: number; factor: number; amount: number | null; at_list: boolean }

const ORDER: OfferKind[] = ['bundle', 'free', 'less', 'percent'];

export function applyOffers(lines: OfferLine[], offers: RunningOffer[]): { off: number; offer_id: number | null }[] {
    const out = lines.map(() => ({ off: 0, offer_id: null as number | null }));
    const gross = lines.map((l) => l.amount ?? lineTotal(l.qty, l.price, l.factor));
    const open = (n: number) => lines[n].at_list && out[n].offer_id === null;
    const sorted = [...offers].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.id - b.id);
    for (const { id, kind, rule } of sorted) {
        if (kind === 'bundle' || kind === 'free') {
            // How much of each product one set needs. In "free" the last one is given for nothing.
            const needs = kind === 'bundle' ? rule.items! : rule.product_id === rule.free_product_id
                ? [{ product_id: rule.product_id!, qty: rule.qty! + rule.free_qty! }]
                : [{ product_id: rule.product_id!, qty: rule.qty! }, { product_id: rule.free_product_id!, qty: rule.free_qty! }];
            const at: number[] = [];
            for (const need of needs) at.push(lines.findIndex((l, n) => l.product_id === need.product_id && l.amount === null && open(n) && !at.includes(n) && l.qty >= need.qty));
            if (at.includes(-1)) continue;
            const sets = Math.min(rule.max ?? Infinity, ...at.map((n, k) => Math.floor(lines[n].qty / needs[k].qty)));
            if (kind === 'bundle') {
                const worth = at.map((n, k) => lineTotal(needs[k].qty * sets, lines[n].price, lines[n].factor));
                const off = worth.reduce((a, b) => a + b, 0) - rule.price! * sets;
                if (off <= 0) continue;
                share(off, worth).forEach((part, k) => { out[at[k]] = { off: Math.min(part, gross[at[k]]), offer_id: id }; });
            } else {
                for (const n of at) out[n].offer_id = id;
                const n = at[at.length - 1];
                out[n].off = Math.min(gross[n], lineTotal(rule.free_qty! * sets, lines[n].price, lines[n].factor));
            }
            continue;
        }
        lines.forEach((l, n) => {
            const fits = rule.product_ids?.length ? rule.product_ids.includes(l.product_id) : rule.category ? l.category === rule.category : true;
            if (!fits || !open(n) || l.qty < (rule.min_qty ?? 0)) return;
            const off = Math.min(gross[n], kind === 'percent' ? mulDiv(gross[n], rule.bp!, 10000) : mulDiv(l.qty, rule.off!, rule.per!));
            if (off > 0) out[n] = { off, offer_id: id };
        });
    }
    return out;
}
