import { useSyncExternalStore } from 'react';
import { API, ApiError, client } from './api';
import { t } from './i18n';
import { dropLock } from './lock';
import { APP, openSqlite } from './native';
import { indexedDb, type Storage } from './storage';
import type { Cart, Customer, HeldBill, LocalSale, Me, Offer, Product } from './types';

/** Everything the screens read. Kept in memory for speed, written through to Storage. */
export interface State {
    booted: boolean; token: string | null; me: Me | null; products: Product[]; customers: Customer[]; categories: string[]; offers: Offer[]; sales: LocalSale[]; held: HeldBill[]; cart: Cart;
    online: boolean; syncing: boolean; syncedAt: number | null; loaded: boolean; failed: string | null;
}
export const emptyCart = (): Cart => ({ lines: [], discount: 0, tier: 'retail', customer: null, exchange: null });

let state: State = { booted: false, token: null, me: null, products: [], customers: [], categories: [], offers: [], sales: [], held: [], cart: emptyCart(), online: true, syncing: false, syncedAt: null, loaded: false, failed: null };
const heard = new Set<() => void>();
export const get = () => state;
export function set(next: Partial<State>) { state = { ...state, ...next }; heard.forEach((f) => f()); }
export const subscribe = (f: () => void) => { heard.add(f); return () => { heard.delete(f); }; };
export const useApp = <T,>(pick: (s: State) => T): T => useSyncExternalStore(subscribe, () => pick(state));

let storage: Storage | null = null;
export const store = () => { if (!storage) throw new Error('Not signed in.'); return storage; };

// Other apps live on the same address, so every name kept in the browser begins with ours.
const SESSION = 'mudi:session';
export const deviceUuid = () => {
    let id = localStorage.getItem('mudi:device');
    if (!id) localStorage.setItem('mudi:device', id = crypto.randomUUID());
    return id;
};
export const api = client(() => state.token, () => { if (state.token) signOut(false); });
/** A picture that only signed-in people may see. The caller frees the address with URL.revokeObjectURL. */
export async function picture(path: string): Promise<string> {
    const res = await fetch(API + path, { headers: { Authorization: `Bearer ${state.token}` } });
    if (!res.ok) throw new Error(t('ছবিটি আনা গেল না।', 'The picture could not be loaded.'));
    return URL.createObjectURL(await res.blob());
}
export const can = (ability: string) => !!state.me?.user.abilities.includes(ability);

async function open(token: string, me: Me) {
    storage = APP ? await openSqlite(me.shop.id) : indexedDb(me.shop.id);
    await storage.raiseMemo(me.device.code, me.device.last_no);
    const [products, customers, sales, held, categories, cart, offers] = await Promise.all([storage.products(), storage.customers(), storage.sales(), storage.held(), storage.get<string[]>('categories'), storage.get<Cart>('cart'), storage.get<Offer[]>('offers')]);
    set({ booted: true, token, me, products, customers, sales, held, categories: categories ?? [], offers: offers ?? [], cart: cart ?? emptyCart(), loaded: products.length > 0 });
}

export async function boot() {
    navigator.storage?.persist?.().catch(() => {});   // ask the browser not to clear unsent bills
    const kept = JSON.parse(localStorage.getItem(SESSION) ?? 'null') as { token: string; me: Me } | null;
    if (kept) await open(kept.token, kept.me);
    else set({ booted: true });
}

export async function signIn(answer: Me & { token: string }) {
    const { token, ...me } = answer;
    localStorage.setItem(SESSION, JSON.stringify({ token, me }));
    await open(token, me);
}

export function keepMe(me: Me) {
    set({ me });
    localStorage.setItem(SESSION, JSON.stringify({ token: state.token, me }));
}

/** Unsent bills stay in the device's storage and go out after the next sign-in to the same shop. */
export async function signOut(tell = true) {
    if (tell) await api('POST', 'auth/logout', undefined, 5).catch(() => {});
    localStorage.removeItem(SESSION);
    dropLock();                  // the next person does not know this PIN
    storage = null;
    set({ token: null, me: null, products: [], customers: [], offers: [], sales: [], held: [], cart: emptyCart(), syncing: false, loaded: false });
}

export function setCart(cart: Cart) {
    set({ cart });
    storage?.set('cart', cart).catch(() => {});
}

/** Stock and dues as they will be once the bills of this device have arrived. */
export function pendingOf(sales: LocalSale[]) {
    const stock = new Map<number, number>();
    const due = new Map<string, number>();
    const points = new Map<string, number>();     // in taka, as they were paid
    for (const s of sales) {
        if (s.status === 'stored') continue;
        for (const i of s.payload.items) stock.set(i.product_id, (stock.get(i.product_id) ?? 0) + i.qty);
        const owed = s.payload.payments.filter((p) => p.method === 'due').reduce((a, p) => a + p.amount, 0);
        if (owed && s.payload.customer) due.set(s.payload.customer.uuid, (due.get(s.payload.customer.uuid) ?? 0) + owed);
        const used = s.payload.payments.filter((p) => p.method === 'points').reduce((a, p) => a + p.amount, 0);
        if (used && s.payload.customer) points.set(s.payload.customer.uuid, (points.get(s.payload.customer.uuid) ?? 0) + used);
    }
    return { stock, due, points };
}
let memo: { sales: LocalSale[]; value: ReturnType<typeof pendingOf> } | null = null;
export const usePending = () => useApp((s) => (memo?.sales === s.sales ? memo : (memo = { sales: s.sales, value: pendingOf(s.sales) })).value);

export { API, ApiError };
