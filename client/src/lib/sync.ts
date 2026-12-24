import type { Customer, LocalSale, Me, Offer, Product } from './types';
import { api, ApiError, get, keepMe, set, store } from './store';

const KEEP = 300;     // stored bills kept for reprinting without internet
const BATCH = 25;
let running: Promise<void> | null = null;
let again = false;
let soon = 0;             // quick tries in a row

interface Result { uuid: string; status: 'stored' | 'duplicate' | 'rejected' | 'retry'; error?: LocalSale['error'] }

/** Sends waiting bills, then fetches what changed. One run at a time, also across tabs of the same browser. */
export function sync(): Promise<void> {
    if (!get().token) return Promise.resolve();
    if (running) { again = true; return running; }
    const locked = (work: () => Promise<void>) => (navigator.locks ? navigator.locks.request('mudi:sync', work) : work());
    running = Promise.resolve(locked(run)).catch(() => {}).finally(() => {
        running = null;
        if (again) { again = false; void sync(); }
    });
    return running;
}

async function run() {
    const token = get().token;
    set({ syncing: true });
    try {
        const busy = await push();
        if (get().token !== token) return;
        await pull();
        set({ online: true, syncedAt: Date.now(), failed: null });
        // The server was busy with another device of the shop. It is free again long before the next round.
        soon = busy ? soon + 1 : 0;
        if (busy && soon <= 5) setTimeout(() => void sync(), 1500 * soon);
    } catch (e) {
        set(e instanceof ApiError && e.offline ? { online: false, failed: e.message } : { failed: e instanceof Error ? e.message : String(e) });
    } finally {
        set({ syncing: false });
    }
}

/** @returns true when the server asked to send some again */
async function push() {
    let busy = false;
    // From storage and not from memory: another tab may have added some.
    const all = await store().sales();
    const waiting = all.filter((s) => s.status === 'waiting').sort((a, b) => a.at - b.at);
    for (let i = 0; i < waiting.length; i += BATCH) {
        const part = waiting.slice(i, i + BATCH);
        const { results } = await api<{ results: Result[] }>('POST', 'sales/sync', { sales: part.map((s) => ({ ...s.payload, ...(s.approve ? { approve: true } : {}) })) }, 60);
        const by = new Map(results.map((r) => [r.uuid, r]));
        const done = part.flatMap((s): LocalSale[] => {
            const r = by.get(s.uuid);
            if (!r || r.status === 'retry') { busy = true; return []; }
            return [r.status === 'rejected' ? { ...s, status: 'rejected', approve: false, error: r.error } : { ...s, status: 'stored', error: undefined }];
        });
        await store().updateSales(done);
        await reload();
    }
    const old = all.filter((s) => s.status === 'stored').slice(KEEP);
    if (old.length) await store().dropSales(old.map((s) => s.uuid));
    return busy;
}

export async function reload() {
    set({ sales: await store().sales() });
}

async function pull() {
    const since = await store().get<string>('catalogAt');       // empty: everything again
    const [me, c] = await Promise.all([
        api<Me>('GET', 'me'),
        api<{ at: string; products: Product[]; customers: Customer[]; categories: string[]; offers: Offer[] }>('GET', 'catalog' + (since ? '?since=' + encodeURIComponent(since) : ''), undefined, 60),
    ]);
    keepMe(me);
    await store().raiseMemo(me.device.code, me.device.last_no);
    await store().putCatalog(c.products, c.customers, !since, c.at);
    await store().set('categories', c.categories);
    await store().set('offers', c.offers);
    if (c.products.length || c.customers.length || !since) set({ products: await store().products(), customers: await store().customers() });
    set({ categories: c.categories, offers: c.offers, loaded: true });
}

export function startSync() {
    void sync();
    const wake = () => { if (document.visibilityState === 'visible') void sync(); };
    const off = () => set({ online: false });
    addEventListener('online', wake);
    addEventListener('offline', off);
    document.addEventListener('visibilitychange', wake);
    const timer = setInterval(wake, 30_000);
    return () => { clearInterval(timer); removeEventListener('online', wake); removeEventListener('offline', off); document.removeEventListener('visibilitychange', wake); };
}
