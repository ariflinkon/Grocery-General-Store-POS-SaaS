import type { Storage } from './storage';
import type { Customer, HeldBill, LocalSale, Product } from './types';

/** The two things this file needs of a database. `change` does all of its statements or none. */
export interface Sql {
    read(sql: string, values?: unknown[]): Promise<Record<string, unknown>[]>;
    change(steps: { statement: string; values: unknown[] }[]): Promise<void>;
    drop(): Promise<void>;
}

export const TABLES = `
create table if not exists products (id integer primary key, body text not null);
create table if not exists customers (uuid text primary key, body text not null);
create table if not exists sales (uuid text primary key, at integer not null, body text not null);
create index if not exists sales_at on sales (at);
create table if not exists held (id text primary key, body text not null);
create table if not exists kv (name text primary key, body text not null);`;

/** Storage of the phone apps. Each row is kept as JSON, because the screens hold everything in memory and never search here. */
export function sqliteStorage(db: Sql): Storage {
    let line: Promise<unknown> = Promise.resolve();      // reading a memo number and writing it must not mix with another bill
    const alone = <T,>(work: () => Promise<T>): Promise<T> => { const now = line.then(work, work); line = now.catch(() => {}); return now; };
    const all = async <T,>(sql: string) => (await db.read(sql)).map((r) => JSON.parse(r.body as string) as T);
    const kept = async (name: string) => { const row = (await db.read('select body from kv where name = ?', [name]))[0]; return row && JSON.parse(row.body as string); };
    const put = (table: string, key: string) => (id: unknown, body: unknown) => ({ statement: `insert or replace into ${table} (${key}, body) values (?, ?)`, values: [id, JSON.stringify(body)] });
    const kv = put('kv', 'name');
    const product = put('products', 'id');
    const customer = put('customers', 'uuid');
    const held = put('held', 'id');
    const sale = (s: LocalSale) => ({ statement: 'insert or replace into sales (uuid, at, body) values (?, ?, ?)', values: [s.uuid, s.at, JSON.stringify(s)] });
    const memo = (code: string) => `memo:${code}`;
    return {
        products: () => all<Product>('select body from products'),
        customers: () => all<Customer>('select body from customers'),
        sales: () => all<LocalSale>('select body from sales order by at desc limit 1000'),
        held: () => all<HeldBill>('select body from held'),
        get: (key) => kept(key),
        set: (key, value) => alone(() => (value === undefined ? db.change([{ statement: 'delete from kv where name = ?', values: [key] }]) : db.change([kv(key, value)]))),
        putCatalog: (products, customers, replace, at) => alone(() => db.change([
            ...(replace ? [{ statement: 'delete from products', values: [] }, { statement: 'delete from customers', values: [] }] : []),
            ...products.map((p) => product(p.id, p)), ...customers.map((c) => customer(c.uuid, c)), kv('catalogAt', at),
        ])),
        addSale: (code, make) => alone(async () => {
            const no = ((await kept(memo(code))) ?? 0) + 1;
            const made = make(no);
            await db.change([{ statement: 'insert into sales (uuid, at, body) values (?, ?, ?)', values: [made.uuid, made.at, JSON.stringify(made)] }, kv(memo(code), no)]);
            return made;
        }),
        updateSales: (sales) => alone(async () => { if (sales.length) await db.change(sales.map(sale)); }),
        dropSales: (uuids) => alone(async () => { if (uuids.length) await db.change(uuids.map((u) => ({ statement: 'delete from sales where uuid = ?', values: [u] }))); }),
        putHeld: (bill) => alone(() => db.change([held(bill.id, bill)])),
        dropHeld: (id) => alone(() => db.change([{ statement: 'delete from held where id = ?', values: [id] }])),
        raiseMemo: (code, no) => alone(async () => { if (((await kept(memo(code))) ?? 0) < no) await db.change([kv(memo(code), no)]); }),
        clear: () => alone(() => db.drop()),
    };
}
