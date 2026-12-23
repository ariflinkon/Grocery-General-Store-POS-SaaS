import { bill, lineTotal, mulDiv, qtyForAmount } from '../domain/calc';
import { todayYmd } from '../domain/format';
import { applyOffers } from '../domain/offers';
import type { Found } from '../domain/scan';
import { mainUnit, priceFor } from '../domain/scan';
import { emptyCart, get, set, setCart, store } from './store';
import { sync } from './sync';
import type { Cart, CartLine, Customer, ListItem, LocalSale, Offer, Payment, Product, Unit } from './types';

export const isMember = (c: Customer | undefined) => !!c?.member_no && (!c.member_until || c.member_until >= todayYmd());

function running(cart: Cart): Offer[] {
    const { offers, customers } = get();
    const day = todayYmd();
    const member = isMember(customers.find((c) => c.uuid === cart.customer?.uuid));
    return offers.filter((o) => !o.ended && o.starts_on <= day && (!o.ends_on || o.ends_on >= day) && (member || !o.members_only));
}

/** The customer has earned something free that is not in the bill yet. */
export function freeToAdd(cart: Cart, applied: { offer_id: number | null }[]): { offer: Offer; product: Product; qty: number } | null {
    for (const offer of running(cart)) {
        const { product_id, qty, free_product_id, free_qty } = offer.rule;
        if (offer.kind !== 'free' || applied.some((a) => a.offer_id === offer.id)) continue;
        const bought = cart.lines.some((l, i) => l.product_id === product_id && applied[i].offer_id === null && l.amount === null && l.price === l.list && l.qty >= qty!);
        const product = bought && get().products.find((p) => p.id === free_product_id && p.active);
        if (product && priceFor(mainUnit(product), cart.tier)) {
            const has = cart.lines.find((l) => l.product_id === product.id)?.qty ?? 0;
            const missing = (product_id === free_product_id ? qty! : 0) + free_qty! - has;
            if (missing > 0) return { offer, product, qty: missing };
        }
    }
    return null;
}

/** What the offers of today take off each line. A line's own `discount` stays what a person gave. */
export function offersOn(cart: Cart): { off: number; offer_id: number | null }[] {
    const now = running(cart);
    if (!now.length) return cart.lines.map(() => ({ off: 0, offer_id: null }));
    const kind = new Map(get().products.map((p) => [p.id, p.category]));
    return applyOffers(cart.lines.map((l) => ({ product_id: l.product_id, category: kind.get(l.product_id) ?? null, qty: l.qty, price: l.price, factor: l.factor, amount: l.amount, at_list: l.price === l.list })), now)
        .map((o, i) => { const l = cart.lines[i]; return { ...o, off: Math.min(o.off, (l.amount ?? lineTotal(l.qty, l.price, l.factor)) - l.discount) }; });
}

export function sums(cart: Cart, roundTo = get().me?.shop.settings.round_to ?? 100) {
    const offers = offersOn(cart);
    return { ...bill(cart.lines.map((l, i) => ({ qty: l.qty, price: l.price, factor: l.factor, discount: l.discount + offers[i].off, amount: l.amount })), cart.discount, roundTo), offers };
}

export function lineOf(product: Product, unit: Unit, qty: number, amount: number | null, cart: Cart): CartLine {
    const price = priceFor(unit, cart.tier);
    return { key: crypto.randomUUID(), product_id: product.id, unit_id: unit.id, name_bn: product.name_bn, name_en: product.name_en, unit_bn: unit.name_bn, unit_en: unit.name_en, base: product.base, factor: unit.factor, qty, price: price ?? 0, list: price, amount, discount: 0 };
}

/** The same item again adds to its line, unless that line was sold for a round amount or at another price. */
export function addToCart(found: Found): string {
    const { cart } = get();
    const unit = found.unit ?? mainUnit(found.product);
    const line = lineOf(found.product, unit, found.qty ?? unit.factor, found.amount ?? null, cart);
    const same = cart.lines.find((l) => l.unit_id === unit.id && l.amount === null && line.amount === null && l.price === line.price && l.discount === 0);
    if (same) {
        setCart({ ...cart, lines: cart.lines.map((l) => (l === same ? { ...l, qty: l.qty + line.qty } : l)) });
        return same.key;
    }
    setCart({ ...cart, lines: [...cart.lines, line] });
    return line.key;
}

export function editLine(key: string, change: Partial<CartLine>) {
    const { cart } = get();
    setCart({ ...cart, lines: cart.lines.map((l) => {
        if (l.key !== key) return l;
        const next = { ...l, ...change };
        // A new weight ends "for 100 taka"; a new price keeps it and finds the weight again.
        if (change.qty !== undefined && change.amount === undefined) next.amount = null;
        if (change.price !== undefined && next.amount !== null && next.price > 0) next.qty = qtyForAmount(next.amount, next.price, next.factor);
        const gross = next.amount ?? lineTotal(next.qty, next.price, next.factor);
        next.discount = Math.min(next.discount, gross);
        return next;
    }) });
}

export function setTier(tier: Cart['tier']) {
    const { cart, products } = get();
    const units = new Map(products.flatMap((p) => p.units.map((u) => [u.id, u] as const)));
    setCart({ ...cart, tier, lines: cart.lines.map((l) => {
        const list = units.has(l.unit_id) ? priceFor(units.get(l.unit_id)!, tier) : l.list;
        if (l.price !== (l.list ?? 0)) return { ...l, list };     // a price typed by hand stays
        const price = list ?? 0;
        return { ...l, list, price, qty: l.amount !== null && price > 0 ? qtyForAmount(l.amount, price, l.factor) : l.qty };
    }) });
}

/** A standing list as a new bill at today's prices. Gives back the names that could not be added. An open bill is put on hold first. */
export async function fillCart(items: ListItem[], customer: Cart['customer'], tier: Cart['tier']): Promise<string[]> {
    if (get().cart.lines.length) await hold();
    const { products } = get();
    const cart: Cart = { ...emptyCart(), tier, customer };
    const missing: string[] = [];
    for (const i of items) {
        const p = products.find((x) => x.id === i.product_id && x.active);
        const u = p?.units.find((x) => x.id === i.unit_id);
        if (!p || !u || priceFor(u, tier) === null) { missing.push(p?.name_bn ?? '?'); continue; }
        cart.lines.push(lineOf(p, u, i.qty, null, cart));
    }
    setCart(cart);
    return missing;
}

/** How far the bill is below the shop's prices, offers left out, as the server counts it, in 1/100 percent. */
export function discountBp(cart: Cart): number {
    let full = 0;
    let given = cart.discount;
    for (const l of cart.lines) {
        const gross = l.amount ?? lineTotal(l.qty, l.price, l.factor);
        const list = l.list === null ? gross : Math.max(gross, lineTotal(l.qty, l.list, l.factor) - (l.amount !== null ? 100 : 0));
        full += list;
        given += list - gross + l.discount;
    }
    return full === 0 ? 0 : Math.ceil((given * 10000) / full);
}

const token = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18)))).replace(/\+/g, '-').replace(/\//g, '_');

/** Finishes the bill on this device. It is kept before anything is printed, and sent when there is internet. */
export async function finish(payments: Payment[]): Promise<LocalSale> {
    const { cart, me, products } = get();
    if (!me) throw new Error('Not signed in.');
    const b = sums(cart);
    const uuid = crypto.randomUUID();
    const soldAt = new Date().toISOString();
    const publicToken = token();
    // The rate goes along, so the tax on the paper and in the books is the same even if a rate changes before the bill is sent.
    const rate = (l: CartLine) => (me.shop.settings.vat ? products.find((p) => p.id === l.product_id)?.vat_bp ?? me.shop.settings.vat_bp : null);
    const tax = cart.lines.map((l, i) => { const bp = rate(l); return { vat_bp: bp, vat: bp === null ? 0 : mulDiv(b.lines[i].net, bp, 10000 + bp) }; });
    const sale = await store().addSale(me.device.code, (no) => {
        const memo_no = `${me.device.code}-${String(no).padStart(6, '0')}`;
        return {
            uuid, memo_no, at: Date.now(), status: 'waiting',
            payload: {
                uuid, memo_no, sold_at: soldAt, seller_id: me.user.id, tier: cart.tier, public_token: publicToken, discount: cart.discount, rounding: b.rounding, total: b.total, customer: cart.customer, delivery: cart.delivery ?? null, buyer_bin: cart.buyer_bin || null,
                items: cart.lines.map((l, i) => ({ product_id: l.product_id, unit_id: l.unit_id, qty: l.qty, unit_price: l.price, discount: l.discount + b.offers[i].off, offer: b.offers[i].off, amount: l.amount, vat_bp: tax[i].vat_bp })), payments,
            },
            receipt: {
                memo_no, sold_at: soldAt, seller: me.user.name, customer: cart.customer && { name: cart.customer.name, phone: cart.customer.phone }, subtotal: b.subtotal, discount: cart.discount, rounding: b.rounding, total: b.total, payments, token: publicToken,
                items: cart.lines.map((l, i) => ({ name_bn: l.name_bn, name_en: l.name_en, unit_bn: l.unit_bn, unit_en: l.unit_en, base: l.base, factor: l.factor, qty: l.qty, unit_price: l.price, discount: l.discount + b.offers[i].off, offer: b.offers[i].off, total: b.lines[i].total, net: b.lines[i].net, ...tax[i] })),
                vat: me.shop.settings.vat ? tax.reduce((a, x) => a + x.vat, 0) : null, bin: me.shop.settings.vat ? me.shop.settings.vat_bin : null, buyer_bin: cart.buyer_bin || null, delivery: cart.delivery ?? null,
                shop: { name: me.shop.name, phone: me.shop.phone, address: me.shop.address, logo: me.shop.logo },
            },
        };
    });
    set({ sales: [sale, ...get().sales] });
    setCart(emptyCart());
    void sync();
    return sale;
}

export async function hold() {
    const { cart, held } = get();
    const row = { id: crypto.randomUUID(), at: Date.now(), cart, total: sums(cart).total };
    await store().putHeld(row);
    set({ held: [...held, row] });
    setCart(emptyCart());
}
export async function resume(id: string) {
    const row = get().held.find((h) => h.id === id);
    if (!row) return;
    if (get().cart.lines.length) await hold();
    await store().dropHeld(id);
    set({ held: get().held.filter((h) => h.id !== id) });
    setCart(row.cart);
}
