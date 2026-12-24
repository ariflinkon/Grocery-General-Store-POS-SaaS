import 'fake-indexeddb/auto';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { type Sql, sqliteStorage, TABLES } from './sqlite';
import { indexedDb, type Storage } from './storage';
import type { Customer, LocalSale, Product } from './types';

function memorySql(): Sql {
    const db = new DatabaseSync(':memory:');
    db.exec(TABLES);
    return {
        read: async (sql, values = []) => db.prepare(sql).all(...(values as string[])) as Record<string, unknown>[],
        change: async (steps) => {
            db.exec('begin');
            try { for (const s of steps) db.prepare(s.statement).run(...(s.values as string[])); db.exec('commit'); } catch (e) { db.exec('rollback'); throw e; }
        },
        drop: async () => db.close(),
    };
}
const bill = (no: number, uuid = crypto.randomUUID()) => ({ uuid, at: no, status: 'waiting', payload: { memo_no: `A-${no}` } }) as unknown as LocalSale;
const product = (id: number, name_bn: string) => ({ id, name_bn }) as Product;
let shop = 0;

describe.each<[string, () => Storage]>([['IndexedDB', () => indexedDb(++shop)], ['SQLite', () => sqliteStorage(memorySql())]])('%s keeps the same promises', (_, open) => {
    it('gives every bill its own number, also when many are made at once', async () => {
        const s = open();
        const made = await Promise.all(Array.from({ length: 20 }, () => s.addSale('A', (no) => bill(no))));
        expect(made.map((m) => m.at).sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_x, i) => i + 1));
        await s.raiseMemo('A', 50);
        await s.raiseMemo('A', 3);
        expect((await s.addSale('A', (no) => bill(no))).at).toBe(51);
        expect((await s.addSale('B', (no) => bill(no))).at).toBe(1);
    });
    it('uses no number for a bill that could not be kept', async () => {
        const s = open();
        const one = await s.addSale('A', (no) => bill(no));
        await expect(s.addSale('A', (no) => bill(no, one.uuid as ReturnType<typeof crypto.randomUUID>))).rejects.toThrow();
        expect((await s.addSale('A', (no) => bill(no))).at).toBe(2);
        expect((await s.sales()).map((x) => x.at)).toEqual([2, 1]);
    });
    it('changes or replaces the catalogue', async () => {
        const s = open();
        const kamal = { uuid: 'c1', name: 'কামাল' } as Customer;
        await s.putCatalog([product(1, 'চাল'), product(2, 'ডাল')], [kamal], true, 't1');
        await s.putCatalog([product(2, 'মসুর ডাল')], [], false, 't2');
        expect((await s.products()).map((p) => p.name_bn).sort()).toEqual(['চাল', 'মসুর ডাল'].sort());
        expect(await s.customers()).toEqual([kamal]);
        await s.putCatalog([product(3, 'লবণ')], [], true, 't3');
        expect(await s.products()).toEqual([product(3, 'লবণ')]);
        expect(await s.get('catalogAt')).toBe('t3');
    });
    it('updates and drops bills, and keeps other things by name', async () => {
        const s = open();
        const a = await s.addSale('A', (no) => bill(no));
        await s.updateSales([{ ...a, status: 'stored' }]);
        expect((await s.sales())[0].status).toBe('stored');
        await s.dropSales([a.uuid]);
        expect(await s.sales()).toEqual([]);
        expect(await s.get('cart')).toBeUndefined();
        await s.set('cart', { lines: [1] });
        expect(await s.get('cart')).toEqual({ lines: [1] });
    });
});
