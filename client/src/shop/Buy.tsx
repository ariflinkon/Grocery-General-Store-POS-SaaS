import { Package, Plus, Trash } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { baseName, dateOf, digits, plain, qtyOf, taka, when } from '../domain/format';
import { mulDiv } from '../domain/calc';
import type { Base } from '../domain/format';
import { t } from '../lib/i18n';
import { api, useApp } from '../lib/store';
import { sync } from '../lib/sync';
import type { Product, Unit } from '../lib/types';
import { Box, Btn, DateBox, Empty, Field, go, Loaded, Money, NumberBox, Pick, problem, say, Text, useBusy, useLoad } from '../ui/kit';
import { nameOf, PickProduct, SaveBar, Tabs } from './parts';
import { Back, type Order, OrdersPage, PAY, payName, type PayMethod, Photos, Suppliers } from './Supply';

interface Line { key: number; product: Product; unit: Unit; qty: number; free: number; cost: number | null; expiry: string; batch_no: string; mrp: number | null; retail: number | null }
interface Old { id: number; at: string; supplier: string | null; invoice_no: string | null; total: number; paid: number; photos: number[]; items: { name_bn: string; name_en: string | null; base: Base; unit_bn: string; unit_en: string; factor: number; qty: number; free_qty: number; cost: number; expiry: string | null }[] }
let keys = 0;

/** What one kilogram, litre or piece really cost, free goods included. */
const each = (l: Pick<Line, 'product' | 'qty' | 'free' | 'cost'>) => mulDiv(l.cost ?? 0, l.product.base === 'pc' ? 1 : 1000, l.qty + l.free);

export function Buy({ path }: { path: string[] }) {
    const [at = '', id] = path;
    const all: [string, string][] = [['', t('মাল তুলুন', 'Add purchase')], ['orders', t('অর্ডার', 'Orders')], ['suppliers', t('সাপ্লায়ার', 'Suppliers')], ['back', t('মাল ফেরত', 'Returns')]];
    const here = all.some(([k]) => k === at) ? at : '';
    return <div className="sheet-page slim"><h1>{here === '' ? t('মাল তুলুন', 'Add purchase') : all.find(([k]) => k === here)![1]}</h1><Tabs at="buy" here={here} all={all} />
        {here === 'orders' ? <OrdersPage /> : here === 'suppliers' ? <Suppliers id={id} /> : here === 'back' ? <Back /> : <StockIn key={id ?? ''} order={at === 'from' ? Number(id) : null} />}</div>;
}

function StockIn({ order }: { order: number | null }) {
    const products = useApp((s) => s.products);
    const [lines, setLines] = useState<Line[]>([]);
    const [open, setOpen] = useState<Line | 'new' | null>(null);
    const [supplier, setSupplier] = useState('');
    const [phone, setPhone] = useState('');
    const [invoice, setInvoice] = useState('');
    const [paid, setPaid] = useState<number | null | undefined>(undefined);
    const [from, setFrom] = useState<PayMethod>('cash');
    const [uuid, setUuid] = useState(() => crypto.randomUUID());
    const [turn, setTurn] = useState(0);
    const [busy, run] = useBusy();
    const people = useLoad(() => api<{ suppliers: { id: number; name: string; phone: string | null; owed: number }[] }>('GET', 'suppliers'), [turn]);
    const known = people.data?.suppliers.find((s) => s.name === supplier.trim());
    // The delivery of an order: its goods stand here already, only the prices are missing.
    useEffect(() => {
        if (order === null) return;
        void api<{ orders: Order[] }>('GET', 'orders').then((r) => {
            const o = r.orders.find((x) => x.id === order && x.status === 'open');
            if (!o) return go('buy');
            if (o.supplier) setSupplier(o.supplier);
            setLines(o.items.flatMap((i) => { const product = products.find((p) => p.id === i.product_id); const unit = product?.units.find((u) => u.id === i.unit_id); return product && unit ? [{ key: ++keys, product, unit, qty: i.qty, free: 0, cost: null, expiry: '', batch_no: '', mrp: null, retail: null }] : []; }));
        }).catch((e) => say(problem(e), true));
    }, [order]); // eslint-disable-line
    const unpriced = lines.some((l) => l.cost === null);
    const total = lines.reduce((a, l) => a + (l.cost ?? 0), 0);
    const pay = paid === undefined ? total : paid ?? 0;
    const save = () => run(async () => {
        await api('POST', 'purchases', { uuid, order_id: order, supplier: known ? { id: known.id } : supplier.trim() ? { name: supplier.trim(), phone: phone || null } : null, invoice_no: invoice || null, paid: pay, paid_from: from,
            items: lines.map((l) => ({ product_id: l.product.id, unit_id: l.unit.id, qty: l.qty, free_qty: l.free, cost: l.cost, expiry: l.expiry || null, batch_no: l.batch_no || null, mrp: l.mrp, ...(l.retail ? { retail: l.retail } : {}) })) });
        say(t('মাল স্টকে উঠেছে।', 'The goods are in stock.'));
        setLines([]); setSupplier(''); setPhone(''); setInvoice(''); setPaid(undefined); setUuid(crypto.randomUUID()); setTurn((n) => n + 1);
        void sync();
        if (order !== null) go('buy');
    });
    const reader = useApp((s) => !!s.me!.ai);
    /** Fills the list from a photo of the supplier's paper. The person checks every line before it is saved. */
    const read = (file: File) => run(async () => {
        const f = new FormData();
        f.append('photo', file);
        const { paper } = await api<{ paper: { supplier: string | null; invoice_no: string | null; items: { written: string; product_id: number | null; unit_id: number | null; qty_k: number | null; cost: number | null }[] } }>('POST', 'ai/paper', f, 120);
        const unknown: string[] = [];
        const found = paper.items.flatMap((i): Line[] => { const product = products.find((p) => p.id === i.product_id); const unit = product?.units.find((u) => u.id === i.unit_id) ?? product?.units[0]; if (!product || !unit || !i.qty_k) { unknown.push(i.written); return []; } return [{ key: ++keys, product, unit, qty: mulDiv(i.qty_k, unit.factor, 1000), free: 0, cost: i.cost, expiry: '', batch_no: '', mrp: null, retail: null }]; });
        setLines([...lines, ...found]);
        if (paper.supplier && !supplier) setSupplier(paper.supplier);
        if (paper.invoice_no && !invoice) setInvoice(paper.invoice_no);
        setUnread(unknown);
        say(t(`${digits(found.length)}টি মাল পড়া গেছে। চালানের সাথে মিলিয়ে নিন।`, `${found.length} items were read. Check them against the paper.`));
    });
    const [unread, setUnread] = useState<string[]>([]);
    return <>
        {reader && <label className="btn">{busy ? t('চালান পড়া হচ্ছে…', 'Reading…') : t('চালানের ছবি থেকে তুলুন', 'Read it from a photo of the paper')}<input type="file" accept="image/*" capture="environment" className="hide" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = ''; }} /></label>}
        {unread.length > 0 && <p className="note">{t(`এগুলো দোকানের মালের সাথে মেলেনি, নিজে যোগ করুন: ${unread.join(', ')}`, `These match nothing in the shop. Add them yourself: ${unread.join(', ')}`)}</p>}
        <div className="panel">{lines.length > 0 && <table className="list"><tbody>{lines.map((l) => <tr key={l.key} className="tap" onClick={() => setOpen(l)}><td><b>{nameOf(l.product)}</b><div className="soft small">{qtyOf({ qty: l.qty, base: l.product.base, factor: l.unit.factor, unit_bn: l.unit.name_bn, unit_en: l.unit.name_en })}{l.free > 0 && ` + ${t('ফ্রি', 'free')} ${qtyOf({ qty: l.free, base: l.product.base, factor: l.unit.factor, unit_bn: l.unit.name_bn, unit_en: l.unit.name_en })}`}{l.cost !== null && ` · ${t('পড়েছে', 'cost')} ${taka(each(l))}/${baseName(l.product.base, true)}`}{l.expiry && ` · ${dateOf(l.expiry)}`}</div></td><td className="num money">{l.cost === null ? <span className="tag warn">{t('দাম লিখুন', 'Write the price')}</span> : taka(l.cost)}</td><td style={{ width: 50 }}><button type="button" className="icon" aria-label={t('বাদ দিন', 'Remove')} onClick={(e) => { e.stopPropagation(); setLines(lines.filter((x) => x.key !== l.key)); }}><Trash size={20} /></button></td></tr>)}</tbody><tfoot><tr><td>{t('মোট', 'Total')}</td><td className="num" style={{ fontSize: 24 }}>{taka(total)}</td><td /></tr></tfoot></table>}
            <div style={{ padding: 12 }}><Btn full look={lines.length ? 'plain' : 'go'} big={!lines.length} onClick={() => setOpen('new')}><Plus size={22} />{lines.length ? t('আরেকটি মাল', 'Another item') : t('কী মাল এল?', 'What came in?')}</Btn></div></div>
        {lines.length > 0 && <div className="panel pad stack">
            <div className="grid2"><Field label={t('কার কাছ থেকে', 'Supplier')}><Text list="people" value={supplier} onValue={setSupplier} maxLength={120} /><datalist id="people">{people.data?.suppliers.map((s) => <option key={s.id} value={s.name} />)}</datalist></Field>
                <Field label={t('চালান নম্বর', 'Invoice no')}><Text value={invoice} onValue={setInvoice} maxLength={60} /></Field></div>
            {supplier.trim() && !known && <Field label={t('নতুন সাপ্লায়ারের মোবাইল', 'Mobile of the new supplier')}><Text inputMode="tel" value={phone} onValue={setPhone} maxLength={20} /></Field>}
            {known && known.owed > 0 && <p className="soft">{t(`আগের দেনা ${taka(known.owed)}`, `You owe them ${taka(known.owed)}`)}</p>}
            <Field label={t('কত দিলেন', 'Paid now')}><Money value={paid === undefined ? total : paid} onValue={setPaid} /></Field>
            {pay > 0 && <Pick value={from} onValue={setFrom} options={PAY.map((m) => [m, payName(m)])} />}
            {pay > total ? <p className="red">{t('মালের দামের চেয়ে বেশি লেখা হয়েছে।', 'This is more than the goods cost.')}</p> : pay < total && <p className={supplier.trim() ? '' : 'red'}>{supplier.trim() ? t(`${taka(total - pay)} দেনা থাকবে।`, `${taka(total - pay)} stays unpaid.`) : t(`${taka(total - pay)} বাকিতে নিলে কার কাছ থেকে নিলেন লিখুন।`, `Name the supplier for the unpaid ${taka(total - pay)}.`)}</p>}
        </div>}
        {lines.length > 0 && <SaveBar busy={busy} disabled={unpriced || pay > total || (pay < total && !supplier.trim())} onSave={save}>{t('স্টকে তুলুন', 'Put into stock')}</SaveBar>}
        {!lines.length && <Before turn={turn} />}
        {open && <Item start={open === 'new' ? null : open} onClose={() => setOpen(null)} onDone={(l) => { setLines(open === 'new' ? [...lines, l] : lines.map((x) => (x.key === l.key ? l : x))); setOpen(null); }} />}
    </>;
}

function Item({ start, onDone, onClose }: { start: Line | null; onDone: (l: Line) => void; onClose: () => void }) {
    const [product, setProduct] = useState<Product | null>(start?.product ?? null);
    const [unit, setUnit] = useState<Unit | null>(start?.unit ?? null);
    const [n, setN] = useState<number | null>(start ? (start.qty * 1000) / start.unit.factor : null);        // in thousandths of the unit
    const [free, setFree] = useState<number | null>(start?.free ? (start.free * 1000) / start.unit.factor : null);
    const [cost, setCost] = useState<number | null>(start?.cost ?? null);
    const [expiry, setExpiry] = useState(start?.expiry ?? '');
    const [batch, setBatch] = useState(start?.batch_no ?? '');
    const [mrp, setMrp] = useState<number | null>(start?.mrp ?? null);
    const [retail, setRetail] = useState<number | null>(start?.retail ?? null);
    const choose = (p: Product | null, u?: Unit) => { setProduct(p); setUnit(p && (u ?? [...p.units].sort((a, b) => b.factor - a.factor)[0])); setN(null); setFree(null); };
    const main = product?.units.find((u) => u.is_default);
    const base = (v: number | null) => mulDiv(v ?? 0, unit?.factor ?? 1, 1000);
    const line = product && unit && n && cost !== null ? { key: start?.key ?? ++keys, product, unit, qty: base(n), free: base(free), cost, expiry, batch_no: batch, mrp, retail } : null;
    const places = product && product.base !== 'pc' ? 3 : 0;
    const scale = (v: number | null) => (v === null ? null : places ? v : v / 1000);
    const back = (v: number | null) => (v === null ? null : places ? v : v * 1000);
    return <Box title={t('মাল তুলুন', 'Add an item')} onClose={onClose} foot={<Btn look="main" big disabled={!line || !line.qty} onClick={() => line && onDone(line)}>{t('তালিকায় রাখুন', 'Add to the list')}</Btn>}>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); if (line?.qty) onDone(line); }}>
            <PickProduct autoFocus label={t('কোন মাল', 'Item')} value={product} onValue={choose} />
            {product && unit && <>
                {product.units.length > 1 && <Pick value={unit.id} onValue={(id) => setUnit(product.units.find((u) => u.id === id)!)} options={product.units.map((u) => [u.id, t(u.name_bn, u.name_en)])} />}
                <div className="grid2"><Field label={`${t('কত', 'How many')} ${t(unit.name_bn, unit.name_en)}`}><NumberBox key={unit.id} autoFocus places={places} value={scale(n)} onValue={(v) => setN(back(v))} /></Field>
                    <Field label={t('ফ্রি পেয়েছেন', 'Free with it')}><NumberBox key={`f${unit.id}`} places={places} value={scale(free)} onValue={(v) => setFree(back(v))} /></Field></div>
                <Field label={t('মোট কত টাকা', 'Total cost')}><Money className="huge" value={cost} onValue={setCost} /></Field>
                {line && line.qty > 0 && <p className="note">{t('প্রতি', 'Each')} {baseName(product.base, true)} {t('পড়েছে', 'cost')} <b>{taka(each(line))}</b>{main?.retail && main.factor === (product.base === 'pc' ? 1 : 1000) ? <> · {t('বেচেন', 'sold at')} {taka(retail ?? main.retail)}{(retail ?? main.retail) < each(line) && <b className="red"> · {t('কেনার চেয়ে কমে বেচছেন', 'below cost')}</b>}</> : null}</p>}
                <div className="grid2"><Field label={t('মেয়াদ', 'Expiry')} hint={product.track_expiry && !expiry ? t('এই মালের মেয়াদ লেখা দরকার', 'This item needs one') : undefined}><DateBox value={expiry} onValue={setExpiry} /></Field>
                    <Field label={t('ব্যাচ নম্বর', 'Batch no')}><Text value={batch} onValue={setBatch} maxLength={60} /></Field>
                    <Field label={t('গায়ের দাম (MRP)', 'MRP')}><Money value={mrp} onValue={setMrp} /></Field>
                    {main && <Field label={t('নতুন খুচরা দাম', 'New retail price') + ` / ${t(main.name_bn, main.name_en)}`} hint={main.retail ? `${t('এখন', 'Now')} ${taka(main.retail)}` : undefined}><Money value={retail} onValue={setRetail} /></Field>}</div></>}
            <button hidden />
        </form>
    </Box>;
}

function Before({ turn }: { turn: number }) {
    const of = useLoad(() => api<{ purchases: Old[] }>('GET', 'purchases'), [turn]);
    const [open, setOpen] = useState<number | null>(null);
    return <section className="stack"><h2>{t('আগে যা তুলেছেন', 'Earlier')}</h2><Loaded of={of}>{(d) => (d.purchases.length ? <div className="panel"><table className="list"><tbody>{d.purchases.map((p) => <tr key={p.id} className="tap" onClick={() => setOpen(open === p.id ? null : p.id)}><td><b>{p.supplier ?? t('নগদ কেনা', 'Bought for cash')}</b> <span className="soft small">{when(p.at)}{p.invoice_no && ` · ${p.invoice_no}`}</span>
        {open === p.id ? <div className="small stack" style={{ gap: 2, marginTop: 6 }}>{p.items.map((i, k) => <span key={k}>{nameOf(i)}: {qtyOf(i)}{i.free_qty > 0 && ` + ${t('ফ্রি', 'free')} ${i.free_qty % i.factor ? plain(i.free_qty, 0) : digits(i.free_qty / i.factor)}`} = {taka(i.cost)}{i.expiry && ` · ${t('মেয়াদ', 'expires')} ${dateOf(i.expiry)}`}</span>)}<Photos purchase={p.id} ids={p.photos} onChange={(photos) => of.setData({ purchases: d.purchases.map((x) => (x.id === p.id ? { ...x, photos } : x)) })} /></div> : <div className="soft small clamp">{p.photos.length > 0 && `${t('ছবি', 'Photos')} ${digits(p.photos.length)} · `}{p.items.map((i) => nameOf(i)).join(', ')}</div>}</td>
        <td className="num"><span className="money">{taka(p.total)}</span>{p.paid < p.total && <div className="small red">{t('দেনা', 'Unpaid')} {taka(p.total - p.paid)}</div>}</td></tr>)}</tbody></table></div> : <Empty icon={<Package size={40} />} title={t('এখনো কোনো মাল তোলা হয়নি', 'Nothing yet')} />)}</Loaded></section>;
}
