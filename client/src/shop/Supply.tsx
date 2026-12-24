import { Camera as CameraIcon, PhoneCall, Plus, Trash, WhatsappLogo } from '@phosphor-icons/react';
import { useEffect, useMemo, useState } from 'react';
import { amountOf, type Base, dateOf, digits, qtyOf, taka, todayYmd } from '../domain/format';
import { orderText, waLink } from '../domain/share';
import { t } from '../lib/i18n';
import { openOut } from '../lib/native';
import { methodName } from '../lib/receipt';
import { api, get, picture, useApp } from '../lib/store';
import { sync } from '../lib/sync';
import type { ListItem, Method, Product } from '../lib/types';
import { Box, Btn, Check, DateBox, Empty, Field, go, Loaded, Money, NumberBox, Pick, problem, say, Text, useBusy, useLoad } from '../ui/kit';
import { phoneOf } from './DueMore';
import { nameOf, PickProduct } from './parts';
import type { Alerts } from './Stock';

export type PayMethod = Method | 'bank';
export const PAY: PayMethod[] = ['cash', 'bkash', 'nagad', 'rocket', 'card', 'bank'];
export const payName = (m: PayMethod) => (m === 'bank' ? t('ব্যাংক', 'Bank') : methodName(m));

export interface Supplier { id: number; name: string; company: string | null; phone: string | null; sr_name: string | null; sr_phone: string | null; visit_days: number[]; owed: number }
const DAYS = () => [t('রবি', 'Sun'), t('সোম', 'Mon'), t('মঙ্গল', 'Tue'), t('বুধ', 'Wed'), t('বৃহঃ', 'Thu'), t('শুক্র', 'Fri'), t('শনি', 'Sat')];
const weekday = (add = 0) => new Date(todayYmd(add) + 'T00:00:00Z').getUTCDay();

// ------------------------------------------------------------------ suppliers and the calendar of their people

export function Suppliers({ id }: { id?: string }) {
    const of = useLoad(() => api<{ suppliers: Supplier[] }>('GET', 'suppliers'), [id]);
    const [edit, setEdit] = useState<Supplier | 'new' | null>(null);
    if (id) return <OneSupplier id={Number(id)} />;
    return <Loaded of={of}>{(d) => <>
        <Btn onClick={() => setEdit('new')}><Plus size={18} />{t('নতুন সাপ্লায়ার', 'New supplier')}</Btn>
        <div className="sum-big"><span>{t('মোট দেনা', 'You owe')}</span><b>{taka(d.suppliers.reduce((a, s) => a + Math.max(0, s.owed), 0))}</b></div>
        <Week of={d.suppliers} />
        {d.suppliers.length ? <div className="panel"><table className="list"><tbody>{d.suppliers.map((s) => <tr key={s.id} className="tap" onClick={() => go(`buy/suppliers/${s.id}`)}><td><b>{s.name}</b><div className="soft small">{[s.company, s.sr_name && `SR ${s.sr_name}`].filter(Boolean).join(' · ')}</div></td><td className="num"><span className="money">{s.owed > 0 ? taka(s.owed) : s.owed < 0 ? t(`অগ্রিম ${taka(-s.owed)}`, `Advance ${taka(-s.owed)}`) : t('শোধ', 'Paid')}</span></td></tr>)}</tbody></table></div>
            : <Empty title={t('এখনো কোনো সাপ্লায়ার নেই', 'No supplier yet')}><p>{t('মাল তোলার সময় নাম লিখলে এখানে উঠবে।', 'A name written with a purchase appears here.')}</p></Empty>}
        {edit && <EditSupplier supplier={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onDone={(n) => { setEdit(null); go(`buy/suppliers/${n}`); }} />}</>}</Loaded>;
}

/** Whose person comes on which of the next seven days. */
function Week({ of }: { of: Supplier[] }) {
    if (!of.some((s) => s.visit_days.length)) return null;
    return <section className="panel"><header><h2>{t('কে কবে আসবেন', 'Who comes when')}</h2></header><div className="week">{[0, 1, 2, 3, 4, 5, 6].map((n) => { const who = of.filter((s) => s.visit_days.includes(weekday(n))); return <div key={n} className={n === 0 ? 'now' : ''}><span>{n === 0 ? t('আজ', 'Today') : DAYS()[weekday(n)]}</span>{who.map((s) => <a key={s.id} href={`#/buy/suppliers/${s.id}`}>{s.name}</a>)}</div>; })}</div></section>;
}

interface Entry { id: number; type: string; amount: number; balance: number; note: string | null; at: string }
function OneSupplier({ id }: { id: number }) {
    const of = useLoad(() => api<{ supplier: Supplier; entries: Entry[] }>('GET', `suppliers/${id}`), [id]);
    const [open, setOpen] = useState<'' | 'pay' | 'edit'>('');
    const name = (e: Entry) => (({ purchase: t('মাল নিলাম', 'Goods taken'), payment: t('টাকা দিলাম', 'Paid'), claim: t('ফেরত মালের টাকা কাটা', 'For goods returned') }) as Record<string, string>)[e.type] ?? e.type;
    return <Loaded of={of}>{({ supplier: s, entries }) => <><a href="#/buy/suppliers">{t('← সব সাপ্লায়ার', '← All suppliers')}</a>
        <div className="head"><div className="grow"><h2 style={{ fontSize: 24 }}>{s.name}</h2><span className="soft">{[s.company, phoneOf(s.phone)].filter(Boolean).join(' · ')}</span></div><Btn look="bare" onClick={() => setOpen('edit')}>{t('ঠিক করুন', 'Edit')}</Btn></div>
        {(s.sr_name || s.visit_days.length > 0) && <p className="soft">{s.sr_name && <>SR {s.sr_name} </>}{s.sr_phone && <a href={`tel:${s.sr_phone}`}><PhoneCall size={16} /> {phoneOf(s.sr_phone)}</a>} {s.visit_days.length > 0 && t(`আসেন ${s.visit_days.map((d) => DAYS()[d]).join(', ')}`, `Comes ${s.visit_days.map((d) => DAYS()[d]).join(', ')}`)}</p>}
        <div className="sum-big"><span>{s.owed < 0 ? t('অগ্রিম দেওয়া আছে', 'Paid in advance') : t('পাবেন', 'You owe them')}</span><b className={s.owed > 0 ? 'red' : ''}>{taka(Math.abs(s.owed))}</b></div>
        <div className="row wrap twin"><Btn look="go" big className="grow" onClick={() => setOpen('pay')}>{t('টাকা দিলাম', 'Pay them')}</Btn><a className="btn big" href="#/buy/back">{t('মাল ফেরত দিন', 'Return goods')}</a></div>
        {entries.length > 0 && <div className="khata"><div className="rule top"><span>{t('তারিখ', 'Date')}</span><span>{t('বিবরণ', 'What')}</span><span className="num given">{t('মাল', 'Goods')}</span><span className="num given">{t('দিলাম', 'Paid')}</span><span className="num only-phone">{t('টাকা', 'Taka')}</span><span className="num">{t('দেনা', 'Owed')}</span></div>
            {[...entries].reverse().map((e) => <div className="rule" key={e.id}><span>{dateOf(e.at).replace(/[,\s]*(\d{4}|[০-৯]{4})$/, '')}</span><div>{name(e)}{e.note && <span className="soft small"> · {e.note}</span>}</div><span className="num given">{e.amount > 0 ? taka(e.amount) : ''}</span><span className="num given">{e.amount < 0 ? taka(-e.amount) : ''}</span><span className={`num only-phone ${e.amount < 0 ? 'paid' : ''}`}>{e.amount < 0 ? taka(e.amount) : `+${taka(e.amount)}`}</span><span className="num">{taka(e.balance)}</span></div>)}</div>}
        {open === 'pay' && <PaySupplier supplier={s} onClose={() => setOpen('')} onDone={(x) => { of.setData(x); setOpen(''); }} />}
        {open === 'edit' && <EditSupplier supplier={s} onClose={() => setOpen('')} onDone={() => { setOpen(''); of.again(); }} />}</>}</Loaded>;
}

function PaySupplier({ supplier: s, onClose, onDone }: { supplier: Supplier; onClose: () => void; onDone: (d: { supplier: Supplier; entries: Entry[] }) => void }) {
    const [amount, setAmount] = useState<number | null>(null);
    const [method, setMethod] = useState<PayMethod>('cash');
    const [note, setNote] = useState('');
    const [uuid] = useState(() => crypto.randomUUID());
    const [busy, run] = useBusy();
    const over = (amount ?? 0) - Math.max(0, s.owed);
    return <Box title={t(`${s.name}-কে কত দিলেন?`, `How much did you pay ${s.name}?`)} onClose={onClose} foot={<Btn look="main" big busy={busy} disabled={!amount} onClick={() => run(async () => onDone(await api('POST', `suppliers/${s.id}/pay`, { uuid, amount, method, note: note || null })))}>{t('টাকা দিলাম', 'Paid')} {amount ? taka(amount) : ''}</Btn>}>
        <Money autoFocus className="huge" value={amount} onValue={setAmount} aria-label={t('টাকা', 'Amount')} />
        {s.owed > 0 && <div className="chips"><button type="button" onClick={() => setAmount(s.owed)}>{t('পুরো দেনা', 'All of it')} {taka(s.owed)}</button></div>}
        <Pick value={method} onValue={setMethod} options={PAY.filter((m) => m !== 'card').map((m) => [m, payName(m)])} />
        {over > 0 && <p className="note">{t(`${taka(over)} অগ্রিম হিসেবে থাকবে।`, `${taka(over)} is kept as an advance.`)}</p>}
        <Field label={t('নোট', 'Note')}><Text value={note} onValue={setNote} maxLength={190} /></Field></Box>;
}

function EditSupplier({ supplier, onClose, onDone }: { supplier: Supplier | null; onClose: () => void; onDone: (id: number) => void }) {
    const [v, set] = useState({ name: supplier?.name ?? '', company: supplier?.company ?? '', phone: phoneOf(supplier?.phone ?? null), sr_name: supplier?.sr_name ?? '', sr_phone: phoneOf(supplier?.sr_phone ?? null), visit_days: supplier?.visit_days ?? [] });
    const [busy, run] = useBusy();
    return <Box title={supplier ? supplier.name : t('নতুন সাপ্লায়ার', 'New supplier')} onClose={onClose} foot={<Btn look="main" big busy={busy} disabled={!v.name.trim()} onClick={() => run(async () => onDone((await api<{ id: number }>('POST', 'suppliers', { ...v, id: supplier?.id, name: v.name.trim() })).id))}>{t('রাখুন', 'Save')}</Btn>}>
        <div className="grid2"><Field label={t('নাম', 'Name')}><Text autoFocus value={v.name} onValue={(name) => set({ ...v, name })} maxLength={120} /></Field><Field label={t('কোম্পানি', 'Company')}><Text value={v.company} onValue={(company) => set({ ...v, company })} maxLength={120} /></Field></div>
        <Field label={t('মোবাইল', 'Mobile')}><Text inputMode="tel" value={v.phone} onValue={(phone) => set({ ...v, phone })} maxLength={20} /></Field>
        <div className="grid2"><Field label={t('SR-এর নাম', 'Name of the SR')}><Text value={v.sr_name} onValue={(sr_name) => set({ ...v, sr_name })} maxLength={120} /></Field><Field label={t('SR-এর মোবাইল', 'Mobile of the SR')}><Text inputMode="tel" value={v.sr_phone} onValue={(sr_phone) => set({ ...v, sr_phone })} maxLength={20} /></Field></div>
        <div className="field"><span>{t('কোন কোন দিন আসেন', 'Comes on')}</span><div className="days">{DAYS().map((n, d) => <button type="button" key={d} aria-pressed={v.visit_days.includes(d)} onClick={() => set({ ...v, visit_days: v.visit_days.includes(d) ? v.visit_days.filter((x) => x !== d) : [...v.visit_days, d].sort() })}>{n}</button>)}</div></div></Box>;
}

// ------------------------------------------------------------------ orders

export interface Order { id: number; supplier_id: number | null; supplier: string | null; phone: string | null; status: 'open' | 'received' | 'cancelled'; items: ListItem[]; note: string | null; at: string }
interface Orders { suggested: (ListItem & { supplier_id: number | null })[]; orders: Order[] }

const lineText = (products: Product[], i: ListItem) => { const p = products.find((x) => x.id === i.product_id); const u = p?.units.find((x) => x.id === i.unit_id); return { p, name: p ? p.name_bn : '?', qty: p && u ? qtyOf({ qty: i.qty, base: p.base, factor: u.factor, unit_bn: u.name_bn, unit_en: u.name_en }) : '' }; };

export function OrdersPage() {
    const products = useApp((s) => s.products);
    const share = useApp((s) => s.me!.share);
    const of = useLoad(() => api<Orders>('GET', 'orders'), []);
    const people = useLoad(() => api<{ suppliers: Supplier[] }>('GET', 'suppliers'), []);
    const [edit, setEdit] = useState<{ supplier_id: number | null; items: ListItem[] } | null>(null);
    const [busy, run] = useBusy();
    const send = (o: Order) => { void api('POST', 'shared', { kind: 'order' }).catch(() => {}); openOut(waLink(orderText(get().me!.shop.name, o.items.map((i) => lineText(products, i)), o.note), o.phone)); };
    return <Loaded of={of}>{(d) => {
        const waiting = new Set(d.orders.filter((o) => o.status === 'open').flatMap((o) => o.items.map((i) => i.product_id)));
        const low = d.suggested.filter((i) => !waiting.has(i.product_id));
        const groups = [...new Set(low.map((i) => i.supplier_id))];
        const name = (id: number | null) => people.data?.suppliers.find((s) => s.id === id)?.name ?? t('সাপ্লায়ার ঠিক নেই', 'No supplier yet');
        return <>
            {groups.map((g) => { const items = low.filter((i) => i.supplier_id === g).map(({ supplier_id: _, ...i }) => i); return <section className="panel" key={g ?? 0}><header><h2 className="grow">{name(g)}</h2><Btn look="go" onClick={() => setEdit({ supplier_id: g, items })}>{t('অর্ডার বানান', 'Make the order')}</Btn></header><table className="list"><tbody>{items.map((i) => { const x = lineText(products, i); return x.p && <tr key={i.product_id}><td><b>{nameOf(x.p)}</b><div className="small red">{t(`আছে ${amountOf(x.p.stock, x.p.base)}`, `${amountOf(x.p.stock, x.p.base)} left`)}</div></td><td className="num">{x.qty}</td></tr>; })}</tbody></table></section>; })}
            {!low.length && <p className="soft">{t('সীমার নিচে নামা সব মালের অর্ডার দেওয়া আছে, বা কোনো মাল কমেনি।', 'Everything that runs low is on order, or nothing runs low.')}</p>}
            <Btn onClick={() => setEdit({ supplier_id: null, items: [] })}><Plus size={18} />{t('অন্য মালের অর্ডার', 'Order something else')}</Btn>
            {d.orders.length > 0 && <section className="stack"><h2>{t('দেওয়া অর্ডার', 'Orders')}</h2><div className="panel">{d.orders.map((o) => <div className="dun" key={o.id}><div className="grow"><b>{o.supplier ?? t('সাপ্লায়ার ঠিক নেই', 'No supplier')}</b> <span className={`tag ${o.status === 'open' ? 'warn' : ''}`}>{{ open: t('আসেনি', 'Waiting'), received: t('এসেছে', 'Received'), cancelled: t('বাতিল', 'Cancelled') }[o.status]}</span><div className="soft small">{dateOf(o.at)} · {o.items.map((i) => { const x = lineText(products, i); return `${x.p ? nameOf(x.p) : x.name} ${x.qty}`; }).join(', ')}</div></div><span />
                {o.status === 'open' && <div className="acts">{share && <Btn onClick={() => send(o)}><WhatsappLogo size={22} />{t('পাঠান', 'Send')}</Btn>}<a className="btn go" href={`#/buy/from/${o.id}`}>{t('মাল এসেছে', 'It has come')}</a><Btn look="bare" busy={busy} onClick={() => run(async () => of.setData(await api('DELETE', `orders/${o.id}`)))}>{t('বাতিল', 'Cancel')}</Btn></div>}</div>)}</div></section>}
            {edit && <OrderBox start={edit} suppliers={people.data?.suppliers ?? []} onClose={() => setEdit(null)} onDone={(x) => { of.setData(x); setEdit(null); }} />}</>;
    }}</Loaded>;
}

function OrderBox({ start, suppliers, onClose, onDone }: { start: { supplier_id: number | null; items: ListItem[] }; suppliers: Supplier[]; onClose: () => void; onDone: (o: Orders) => void }) {
    const products = useApp((s) => s.products);
    const [who, setWho] = useState(start.supplier_id ?? 0);
    const [items, setItems] = useState(start.items);
    const [note, setNote] = useState('');
    const [uuid] = useState(() => crypto.randomUUID());
    const [busy, run] = useBusy();
    const add = (p: Product | null) => { if (p && !items.some((i) => i.product_id === p.id)) { const u = [...p.units].sort((a, b) => b.factor - a.factor)[0]; setItems([...items, { product_id: p.id, unit_id: u.id, qty: u.factor }]); } };
    const put = (k: number, change: Partial<ListItem>) => setItems(items.map((i, n) => (n === k ? { ...i, ...change } : i)));
    return <Box wide title={t('অর্ডার', 'Order')} onClose={onClose} foot={<Btn look="main" big busy={busy} disabled={!items.length || items.some((i) => !i.qty)} onClick={() => run(async () => onDone(await api('POST', 'orders', { uuid, supplier_id: who || null, items, note: note || null })))}>{t('অর্ডার রাখুন', 'Save the order')}</Btn>}>
        <Field label={t('কার কাছে', 'To')}><select className="input" value={who} onChange={(e) => setWho(+e.target.value)}><option value={0}>{t('পরে ঠিক করব', 'Decide later')}</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        <PickProduct label={t('মাল যোগ করুন', 'Add an item')} value={null} onValue={add} />
        {items.length > 0 && <div className="lots">{items.map((i, k) => { const p = products.find((x) => x.id === i.product_id); const u = p?.units.find((x) => x.id === i.unit_id); return p && u && <div key={i.product_id}><b className="grow">{nameOf(p)}</b><NumberBox places={0} value={Math.round(i.qty / u.factor)} onValue={(v) => put(k, { qty: (v ?? 0) * u.factor })} aria-label={nameOf(p)} />
            <select className="input" value={u.id} onChange={(e) => { const next = p.units.find((x) => x.id === +e.target.value)!; put(k, { unit_id: next.id, qty: Math.max(1, Math.round(i.qty / next.factor)) * next.factor }); }} aria-label={t('মাপ', 'Unit')}>{p.units.map((x) => <option key={x.id} value={x.id}>{t(x.name_bn, x.name_en)}</option>)}</select>
            <button type="button" className="icon" aria-label={t('বাদ দিন', 'Remove')} onClick={() => setItems(items.filter((_, n) => n !== k))}><Trash size={18} /></button></div>; })}</div>}
        <Field label={t('নোট', 'Note')}><Text value={note} onValue={setNote} maxLength={190} placeholder={t('যেমন শনিবার সকালে লাগবে', 'Such as needed on Saturday')} /></Field></Box>;
}

// ------------------------------------------------------------------ goods that go back

interface ClaimItem { id: number; name_bn: string; name_en: string | null; base: Base; qty: number; cost: number; expiry: string | null }
interface Claim { id: number; supplier: string; reason: string; note: string | null; cost: number; at: string; settled_by: string | null; settled_amount: number | null; items: ClaimItem[] }
const byName = (b: string) => (({ credit: t('দেনা থেকে কাটা', 'Taken off the debt'), cash: t('নগদ ফেরত', 'Cash back'), goods: t('নতুন মাল দিয়েছে', 'Fresh goods'), none: t('কিছু দেয়নি', 'Nothing given') }) as Record<string, string>)[b] ?? b;

export function Back() {
    const of = useLoad(() => api<{ claims: Claim[] }>('GET', 'claims'), []);
    const [open, setOpen] = useState<Claim | 'new' | null>(null);
    return <Loaded of={of}>{(d) => <>
        <p className="soft">{t('মেয়াদ শেষ বা নষ্ট মাল সাপ্লায়ারকে ফেরত দিলে লিখুন। মাল তখনই স্টক থেকে নামে, সাপ্লায়ার কী দিল তা পরে লেখা যায়।', 'Write expired or broken goods you hand back. They leave the stock at once; what the supplier gives is written later.')}</p>
        <Btn look="go" big onClick={() => setOpen('new')}>{t('মাল ফেরত দিন', 'Return goods')}</Btn>
        {d.claims.length > 0 && <div className="panel"><table className="list"><tbody>{d.claims.map((c) => <tr key={c.id} className={c.settled_by ? '' : 'tap'} onClick={() => { if (!c.settled_by) setOpen(c); }}><td><b>{c.supplier}</b> <span className={`tag ${c.settled_by ? '' : 'warn'}`}>{c.settled_by ? byName(c.settled_by) : t('এখনো কিছু দেয়নি', 'Waiting')}</span><div className="soft small">{dateOf(c.at)} · {c.items.map((i) => `${nameOf(i)} ${amountOf(i.qty, i.base)}`).join(', ')}</div></td><td className="num"><span className="money">{taka(c.cost)}</span>{c.settled_by && c.settled_amount! < c.cost && <div className="small red">{t(`লোকসান ${taka(c.cost - c.settled_amount!)}`, `Lost ${taka(c.cost - c.settled_amount!)}`)}</div>}</td></tr>)}</tbody></table></div>}
        {open === 'new' && <NewClaim onClose={() => setOpen(null)} onDone={(x) => { of.setData(x); setOpen(null); }} />}
        {open && open !== 'new' && <Settle claim={open} onClose={() => setOpen(null)} onDone={(x) => { of.setData(x); setOpen(null); }} />}</>}</Loaded>;
}

interface Lot { batch_id: number; name_bn: string; name_en: string | null; base: Base; have: number; expiry: string | null; days: number | null; qty: number | null }
function NewClaim({ onClose, onDone }: { onClose: () => void; onDone: (d: { claims: Claim[] }) => void }) {
    const people = useLoad(() => api<{ suppliers: Supplier[] }>('GET', 'suppliers'), []);
    const old = useLoad(() => api<Alerts>('GET', 'stock/alerts'), []);
    const [who, setWho] = useState(0);
    const [reason, setReason] = useState<'expired' | 'damaged' | 'other'>('expired');
    const [lots, setLots] = useState<Lot[]>([]);
    const [uuid] = useState(() => crypto.randomUUID());
    const [busy, run] = useBusy();
    const near = useMemo<Lot[]>(() => (old.data?.expiring ?? []).map((b) => ({ batch_id: b.id, name_bn: b.name_bn, name_en: b.name_en, base: b.base, have: b.qty, expiry: b.expiry, days: b.days, qty: b.qty })), [old.data]);
    const toggle = (l: Lot) => setLots(lots.some((x) => x.batch_id === l.batch_id) ? lots.filter((x) => x.batch_id !== l.batch_id) : [...lots, l]);
    const other = (p: Product | null) => { if (p) void api<{ batches: { id: number; qty: number; expiry: string | null }[] }>('GET', `products/${p.id}/batches`).then((r) => { const b = r.batches.filter((x) => x.qty > 0 && !lots.some((l) => l.batch_id === x.id)); if (!b.length) say(t('এই মাল স্টকে নেই।', 'None of it is in stock.'), true); setLots((all) => [...all, ...b.map((x) => ({ batch_id: x.id, name_bn: p.name_bn, name_en: p.name_en, base: p.base, have: x.qty, expiry: x.expiry, days: null, qty: null }))]); }).catch((e) => say(problem(e), true)); };
    const good = lots.filter((l) => l.qty);
    return <Box wide title={t('মাল ফেরত দিন', 'Return goods')} onClose={onClose} foot={<Btn look="main" big busy={busy} disabled={!who || !good.length || good.some((l) => l.qty! > l.have)} onClick={() => run(async () => { onDone(await api('POST', 'claims', { uuid, supplier_id: who, reason, items: good.map((l) => ({ batch_id: l.batch_id, qty: l.qty })) })); void sync(); })}>{t('ফেরত দিলাম', 'Handed back')}</Btn>}>
        <Field label={t('কাকে', 'To')}><select className="input" value={who} onChange={(e) => setWho(+e.target.value)}><option value={0} disabled>{t('সাপ্লায়ার বাছুন', 'Choose the supplier')}</option>{people.data?.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        <Pick value={reason} onValue={setReason} options={[['expired', t('মেয়াদ শেষ', 'Expired')], ['damaged', t('নষ্ট', 'Broken')], ['other', t('অন্য কারণ', 'Other')]]} />
        {near.length > 0 && <section className="stack"><h2>{t('মেয়াদ শেষ বা কাছাকাছি', 'Expired or close to it')}</h2><div>{near.map((l) => <Check key={l.batch_id} on={lots.some((x) => x.batch_id === l.batch_id)} onValue={() => toggle(l)}><b>{nameOf(l)}</b> {amountOf(l.have, l.base)} <span className={l.days! < 0 ? 'red small' : 'soft small'}>{l.days! < 0 ? t('মেয়াদ শেষ', 'expired') : t(`${digits(l.days!)} দিন আছে`, `${l.days} days left`)}</span></Check>)}</div></section>}
        <PickProduct label={t('অন্য মাল', 'Another item')} value={null} onValue={other} />
        {lots.length > 0 && <div className="lots two">{lots.map((l) => <div key={l.batch_id}><div className="grow"><b>{nameOf(l)}</b><div className="soft small">{t(`আছে ${amountOf(l.have, l.base)}`, `${amountOf(l.have, l.base)} there`)}{l.expiry && ` · ${dateOf(l.expiry)}`}</div></div><NumberBox places={l.base === 'pc' ? 0 : 3} value={l.qty} unit={l.base === 'pc' ? t('পিস', 'pc') : l.base === 'g' ? t('কেজি', 'kg') : t('লিটার', 'l')} className={l.qty! > l.have ? 'wrong' : ''} onValue={(qty) => setLots(lots.map((x) => (x.batch_id === l.batch_id ? { ...x, qty } : x)))} aria-label={nameOf(l)} /></div>)}</div>}</Box>;
}

function Settle({ claim: c, onClose, onDone }: { claim: Claim; onClose: () => void; onDone: (d: { claims: Claim[] }) => void }) {
    const [by, setBy] = useState<'credit' | 'cash' | 'goods' | 'none'>('credit');
    const [amount, setAmount] = useState<number | null>(c.cost);
    const [expiry, setExpiry] = useState<Record<number, string>>({});
    const [busy, run] = useBusy();
    const money = by === 'credit' || by === 'cash';
    const lost = c.cost - (money ? amount ?? 0 : by === 'goods' ? c.cost : 0);
    return <Box title={t(`${c.supplier} কী দিলেন?`, `What did ${c.supplier} give?`)} onClose={onClose} foot={<Btn look="main" big busy={busy} disabled={money && amount === null} onClick={() => run(async () => { onDone(await api('POST', `claims/${c.id}`, { by, ...(money ? { amount } : {}), expiry })); void sync(); })}>{t('লিখে রাখুন', 'Write it down')}</Btn>}>
        <div className="choices">{(['credit', 'cash', 'goods', 'none'] as const).map((b) => <label key={b}><input type="radio" name="by" checked={by === b} onChange={() => setBy(b)} />{byName(b)}</label>)}</div>
        {money && <Field label={t('কত টাকা', 'How much')}><Money className="huge" value={amount} onValue={setAmount} /></Field>}
        {by === 'goods' && c.items.map((i) => <Field key={i.id} label={t(`${i.name_bn}-এর নতুন মেয়াদ`, `New expiry of ${i.name_en ?? i.name_bn}`)}><DateBox value={expiry[i.id] ?? ''} onValue={(v) => setExpiry({ ...expiry, [i.id]: v })} /></Field>)}
        <div className="settle"><div><span>{t('মালের কেনা দাম', 'The goods had cost')}</span><b>{taka(c.cost)}</b></div>{lost > 0 && <div><span>{t('লোকসান ধরা হবে', 'Counted as a loss')}</span><b className="red">{taka(lost)}</b></div>}</div></Box>;
}

// ------------------------------------------------------------------ photos of the paper

/** Made smaller on the phone first: a chalan of 6 MB would take minutes on a weak line. */
async function shrink(file: File): Promise<Blob> {
    const img = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const k = Math.min(1, 1800 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    [c.width, c.height] = [Math.round(img.width * k), Math.round(img.height * k)];
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error())), 'image/jpeg', 0.75));
}

export function Photos({ purchase, ids, onChange }: { purchase: number; ids: number[]; onChange: (ids: number[]) => void }) {
    const [busy, run] = useBusy();
    const add = (file: File) => run(async () => {
        const f = new FormData();
        f.append('file', await shrink(file).catch(() => { throw new Error(t('ছবিটি পড়া গেল না।', 'The picture could not be read.')); }), 'chalan.jpg');
        onChange((await api<{ photos: number[] }>('POST', `purchases/${purchase}/photos`, f, 90)).photos);
    });
    return <div className="row wrap" onClick={(e) => e.stopPropagation()}>{ids.map((id) => <Photo key={id} path={`purchases/${purchase}/photos/${id}`} />)}
        {ids.length < 6 && <label className="btn"><CameraIcon size={20} />{busy ? t('যাচ্ছে…', 'Sending…') : t('চালানের ছবি', 'Photo of the paper')}<input type="file" accept="image/*" capture="environment" className="hide" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void add(f); }} /></label>}</div>;
}

function Photo({ path }: { path: string }) {
    const [url, setUrl] = useState('');
    const [big, setBig] = useState(false);
    useEffect(() => { let at = ''; let gone = false; void picture(path).then((u) => { if (gone) URL.revokeObjectURL(u); else setUrl(at = u); }).catch(() => {}); return () => { gone = true; if (at) URL.revokeObjectURL(at); }; }, [path]);
    return <><button type="button" className="thumb" onClick={() => setBig(true)} aria-label={t('ছবি বড় করুন', 'Enlarge')}>{url && <img src={url} alt="" />}</button>{big && <Box wide title={t('চালান', 'Paper')} onClose={() => setBig(false)}><img src={url} alt={t('চালানের ছবি', 'Photo of the paper')} style={{ width: '100%' }} /></Box>}</>;
}
