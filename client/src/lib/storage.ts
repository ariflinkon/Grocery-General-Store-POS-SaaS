import Dexie, { type Table } from 'dexie';
import type { Customer, HeldBill, LocalSale, Product } from './types';

/**
 * What the device keeps. The rest of the app knows only this interface, so the phone apps can put SQLite behind it.
 * Nothing here is the truth about stock or money: the server's ledgers are. A bill stays here until the server has it.
 */
export interface Storage {
    products(): Promise<Product[]>;
    customers(): Promise<Customer[]>;
    sales(): Promise<LocalSale[]>;
    held(): Promise<HeldBill[]>;
    get<T>(key: string): Promise<T | undefined>;
    set(key: string, value: unknown): Promise<void>;
    putCatalog(products: Product[], customers: Customer[], replace: boolean, at: string): Promise<void>;
    /** The next memo number and the bill in one step: either both are kept or neither. */
    addSale(code: string, make: (no: number) => LocalSale): Promise<LocalSale>;
    updateSales(sales: LocalSale[]): Promise<void>;
    dropSales(uuids: string[]): Promise<void>;
    putHeld(bill: HeldBill): Promise<void>;
    dropHeld(id: string): Promise<void>;
    raiseMemo(code: string, no: number): Promise<void>;
    clear(): Promise<void>;
}

class Db extends Dexie {
    products!: Table<Product, number>;
    customers!: Table<Customer, string>;
    sales!: Table<LocalSale, string>;
    held!: Table<HeldBill, string>;
    kv!: Table<{ key: string; value: unknown }, string>;

    constructor(name: string) {
        super(name);
        this.version(1).stores({ products: 'id', customers: 'uuid', sales: 'uuid, status, at', held: 'id', kv: 'key' });
    }
}

/** One database per shop, so signing in to another shop on the same computer mixes nothing. */
export function indexedDb(shopId: number): Storage {
    const db = new Db(`pos-${shopId}`);
    const memoKey = (code: string) => `memo:${code}`;
    const last = async (code: string) => ((await db.kv.get(memoKey(code)))?.value as number) ?? 0;
    return {
        products: () => db.products.toArray(),
        customers: () => db.customers.toArray(),
        sales: () => db.sales.orderBy('at').reverse().limit(1000).toArray(),
        held: () => db.held.toArray(),
        get: async <T,>(key: string) => (await db.kv.get(key))?.value as T | undefined,
        set: async (key, value) => { await db.kv.put({ key, value }); },
        putCatalog: (products, customers, replace, at) => db.transaction('rw', db.products, db.customers, db.kv, async () => {
            if (replace) await Promise.all([db.products.clear(), db.customers.clear()]);
            await db.products.bulkPut(products);
            await db.customers.bulkPut(customers);
            await db.kv.put({ key: 'catalogAt', value: at });
        }),
        addSale: (code, make) => db.transaction('rw', db.sales, db.kv, async () => {
            const no = (await last(code)) + 1;
            const sale = make(no);
            await db.sales.add(sale);
            await db.kv.put({ key: memoKey(code), value: no });
            return sale;
        }),
        updateSales: async (sales) => { await db.sales.bulkPut(sales); },
        dropSales: async (uuids) => { await db.sales.bulkDelete(uuids); },
        putHeld: async (bill) => { await db.held.put(bill); },
        dropHeld: async (id) => { await db.held.delete(id); },
        raiseMemo: (code, no) => db.transaction('rw', db.kv, async () => { if ((await last(code)) < no) await db.kv.put({ key: memoKey(code), value: no }); }),
        clear: async () => { await db.delete(); },
    };
}
