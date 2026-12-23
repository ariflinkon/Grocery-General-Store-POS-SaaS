import type { Product, Unit } from '../lib/types';
import { lineTotal, qtyForAmount } from './calc';
import { latin } from './format';

export interface Found { product: Product; unit: Unit; qty?: number; amount?: number }

const checkDigit = (d: string) => (10 - [...d.slice(0, 12)].reduce((s, c, i) => s + Number(c) * (i % 2 ? 3 : 1), 0) % 10) % 10;

/** The label of a scale: PP NNNNN VVVVV C, the shop's prefix, the product number and grams or taka. */
export function readScaleLabel(code: string, prefix: string, holds: 'weight' | 'price'): { plu: number; grams?: number; paisa?: number } | null {
    if (!/^\d{13}$/.test(code) || !code.startsWith(prefix) || checkDigit(code) !== Number(code[12])) return null;
    const value = Number(code.slice(7, 12));
    if (value === 0) return null;
    return holds === 'weight' ? { plu: Number(code.slice(2, 7)), grams: value } : { plu: Number(code.slice(2, 7)), paisa: value * 100 };
}

export function findCode(code: string, products: Product[], settings: { scale_prefix: string; scale_value: 'weight' | 'price' }): Found | null {
    for (const product of products) for (const unit of product.units) if (product.active && unit.barcodes.includes(code)) return { product, unit };
    const label = readScaleLabel(code, settings.scale_prefix, settings.scale_value);
    const product = label && products.find((p) => p.active && p.plu === label.plu);
    if (!label || !product) return null;
    const unit = mainUnit(product);
    if (label.grams) return { product, unit, qty: label.grams };
    if (!unit.retail) return null;
    return { product, unit, qty: qtyForAmount(label.paisa!, unit.retail, unit.factor), amount: label.paisa };
}

export const mainUnit = (p: Product): Unit => p.units.find((u) => u.is_default) ?? p.units[0];

const flat = (s: string) => latin(s.normalize('NFC').toLowerCase()).replace(/[\s()\-,.\u200c\u200d]+/g, ' ').trim();
const index = new WeakMap<Product, { names: string; code: string }>();
const read = (p: Product) => {
    let i = index.get(p);
    if (!i) index.set(p, i = { names: ` ${flat(p.name_bn)} ${flat(p.name_en ?? '')}`, code: flat(p.shortcode ?? '') });
    return i;
};

/** Bangla or English, any word order. A short code that fits exactly comes first, then names that begin with what was typed. */
export function search(products: Product[], query: string, limit = 40): Product[] {
    const words = flat(query).split(' ').filter(Boolean);
    if (!words.length) return [];
    const whole = words.join(' ');
    const hits: [number, Product][] = [];
    for (const p of products) {
        if (!p.active) continue;
        const { names, code } = read(p);
        if (code && code === whole) hits.push([0, p]);
        else if (words.every((w) => names.includes(w) || code.startsWith(w))) hits.push([names.startsWith(' ' + whole) ? 1 : words.every((w) => names.includes(' ' + w)) ? 2 : 3, p]);
    }
    return hits.sort((a, b) => a[0] - b[0] || a[1].name_bn.localeCompare(b[1].name_bn, 'bn')).slice(0, limit).map((h) => h[1]);
}

/** Above the printed or the government price. */
export function overCap(unit: Unit, price: number): number | null {
    const caps = [unit.mrp, unit.gov_price].filter((x): x is number => !!x);
    const cap = caps.length ? Math.min(...caps) : null;
    return cap !== null && price > cap ? cap : null;
}

export const priceFor = (unit: Unit, tier: 'retail' | 'wholesale') => (tier === 'wholesale' ? unit.wholesale ?? unit.retail : unit.retail);
export { lineTotal };
