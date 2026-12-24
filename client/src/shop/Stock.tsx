import { CheckCircle, ClockCounterClockwise, Trash } from '@phosphor-icons/react';
import { useState } from 'react';
import { amountOf, dateOf, digits, taka, when } from '../domain/format';
import { t } from '../lib/i18n';
import { api, can, get, useApp } from '../lib/store';
import { sync } from '../lib/sync';
import type { Base } from '../domain/format';
import type { Product } from '../lib/types';
import { Btn, Empty, Field, Loaded, Money, Pick, say, Text, useBusy, useLoad } from '../ui/kit';
import { nameOf, PickProduct, QtyBox, SaveBar, Tabs } from './parts';

interface Row { name_bn: string; name_en: string | null; base: Base }
export interface Alerts { low: (Row & { id: number; stock: number; low_stock: number })[]; expiring: (Row & { product_id: number; id: number; days: number; expiry: string; qty: number; cost: number; batch_no: string | null })[] }

export function Stock({ tab = '' }: { tab?: string }) {
    const has = useApp((s) => s.me!.shop.plan?.features) ?? {};
    const branches = useApp((s) => s.me!.branch.all.length);
    const all = [['', t('কী ফুরাচ্ছে', 'Running out')], ...(has.stock_audit ? [['count', t('স্টক মেলান', 'Count stock')]] : []), ...(has.repacking ? [['repack', t('প্যাকেট করা', 'Repack')]] : []), ['loss', t('নষ্ট ও ঘাটতি', 'Damage & loss')], ...(branches > 1 ? [['move', t('শাখায় পাঠান', 'To a branch')]] : []), ['history', t('আগের কাজ', 'History')]] as [string, string][];
    const here = all.some(([k]) => k === tab) ? tab : '';
    return <div className="sheet-page slim"><h1>{t('স্টক', 'Stock')}</h1><Tabs at="stock" here={here} all={all} />
        {here === '' ? <Running /> : here === 'count' ? <Count /> : here === 'repack' ? <Repack /> : here === 'loss' ? <Loss /> : here === 'move' ? <MoveGoods /> : <History />}</div>;
}

function Running() {
    const of = useLoad(() => api<Alerts>('GET', 'stock/alerts'), []);
    const [days, setDays] = useState(30);
    return <Loaded of={of}>{(d) => { const soon = d.expiring.filter((b) => b.days <= days); return <>
        <section className="panel"><header><h2 className="grow">{t('মেয়াদ', 'Expiry')}</h2><Pick value={days} onValue={setDays} options={[[30, t('৩০ দিন', '30 days')], [15, t('১৫ দিন', '15 days')], [7, t('৭ দিন', '7 days')]]} /></header>
            {soon.length ? <table className="list"><tbody>{soon.map((b) => <tr key={b.id}><td><a href={`#/goods/${b.product_id}`} style={{ color: 'inherit', textDecoration: 'none' }}><b>{nameOf(b)}</b></a><div className="soft small">{dateOf(b.expiry)}{b.batch_no && ` · ${b.batch_no}`}</div></td><td className="num">{amountOf(b.qty, b.base)}</td><td className="num"><span className={`tag ${b.days <= 7 ? 'bad' : 'warn'}`}>{b.days < 0 ? t('মেয়াদ শেষ', 'Expired') : b.days === 0 ? t('আজ শেষ দিন', 'Last day') : t(`${digits(b.days)} দিন আছে`, `${b.days} days`)}</span></td></tr>)}</tbody></table>
                : <p className="soft row" style={{ padding: 16 }}><CheckCircle size={22} />{t(`${digits(days)} দিনের মধ্যে কোনো মালের মেয়াদ শেষ হচ্ছে না।`, `Nothing expires within ${days} days.`)}</p>}</section>
        <section className="panel"><header><h2 className="grow">{t('কম আছে', 'Low stock')}</h2>{can('purchase') && <a className="btn" href="#/buy">{t('মাল তুলুন', 'Add stock')}</a>}</header>
            {d.low.length ? <table className="list"><tbody>{d.low.map((p) => <tr key={p.id}><td><a href={`#/goods/${p.id}`} style={{ color: 'inherit', textDecoration: 'none' }}><b>{nameOf(p)}</b></a>{p.stock < 0 && <div className="small red">{t('কেনার হিসাব তোলা হয়নি, তার আগেই বিক্রি', 'Sold before the purchase was written')}</div>}</td><td className={`num ${p.stock <= 0 ? 'red' : ''}`}><b>{amountOf(p.stock, p.base)}</b></td><td className="num soft small">{t('সীমা', 'Limit')} {amountOf(p.low_stock, p.base)}</td></tr>)}</tbody></table>
                : <p className="soft row" style={{ padding: 16 }}><CheckCircle size={22} />{t('কোনো মাল সীমার নিচে নামেনি।', 'Nothing is below its limit.')}</p>}</section></>; }}</Loaded>;
}

/** Counting takes an hour and more, so the count stays on the phone until it is sent. */
function Count() {
    const key = `mudi:count-${useApp((s) => s.me!.shop.id)}`;
    const products = useApp((s) => s.products);
    const [rows, setRows] = useState<{ id: number; counted: number }[]>(() => JSON.parse(localStorage.getItem(key) ?? '[]'));
    const [product, setProduct] = useState<Product | null>(null);
    const [qty, setQty] = useState<number | null>(null);
    const [done, setDone] = useState<{ product: string; base: Base; counted: number; difference: number; cost: number }[] | null>(null);
    const [busy, run] = useBusy();
    const keep = (r: typeof rows) => { setRows(r); localStorage.setItem(key, JSON.stringify(r)); };
    const add = () => { if (product && qty !== null) { keep([{ id: product.id, counted: qty }, ...rows.filter((r) => r.id !== product.id)]); setProduct(null); setQty(null); } };
    const send = () => run(async () => {
        await sync();
        if (get().sales.some((s) => s.status === 'waiting')) throw new Error(t('আগে এই ডিভাইসের বিলগুলো জমা হতে হবে। ইন্টারনেট দেখে আবার চাপুন।', 'The bills of this device must be sent first. Check the internet and try again.'));
        const r = await api<{ document: { meta: { items: NonNullable<typeof done> } } }>('POST', 'stock/audit', { uuid: crypto.randomUUID(), items: rows.map((x) => ({ product_id: x.id, counted: x.counted })) });
        setDone(r.document.meta.items);
        keep([]);
        void sync();
    });
    if (done) { const off = done.filter((d) => d.difference); return <><p className="note">{off.length ? t(`${digits(done.length)}টি গোনা হয়েছে, ${digits(off.length)}টিতে অমিল ছিল। স্টক এখন আপনার গোনা মতো।`, `${done.length} counted, ${off.length} were different. Stock now is what you counted.`) : t(`${digits(done.length)}টি গোনা হয়েছে, সব মিলেছে।`, `${done.length} counted, all correct.`)}</p>
        {off.length > 0 && <div className="panel"><table className="list"><tbody>{off.map((d) => <tr key={d.product}><td><b>{d.product}</b></td><td className="num">{amountOf(d.counted, d.base)}</td><td className={`num ${d.difference < 0 ? 'red' : ''}`}><b>{amountOf(Math.abs(d.difference), d.base)} {d.difference < 0 ? t('কম', 'short') : t('বেশি', 'over')}</b>{d.cost !== 0 && <div className="small">{taka(Math.abs(d.cost))}</div>}</td></tr>)}</tbody></table></div>}
        <Btn onClick={() => setDone(null)}>{t('আবার গুনুন', 'Count more')}</Btn></>; }
    return <>
        <p className="soft">{t('তাকের মাল গুনে লিখুন। স্ক্যান করেও বাছা যায়। সব লেখা হলে নিচের বাটন চাপুন। দোকান বন্ধ থাকলে গোনা সবচেয়ে ঠিক হয়।', 'Count what is on the shelf and write it. Then press the button below. It works best while the shop is closed.')}</p>
        <form className="panel pad stack" onSubmit={(e) => { e.preventDefault(); add(); }}><PickProduct unit label={t('কোন মাল', 'Item')} value={product} onValue={(p) => { setProduct(p); setQty(null); }} />
            {product && <div className="row" style={{ alignItems: 'end' }}><div className="grow"><Field label={t('গুনে কত পেলেন', 'How much did you count')}><QtyBox autoFocus className="huge" base={product.base} value={qty} onValue={setQty} /></Field></div><Btn big look="main" disabled={qty === null} onClick={add}>{t('লিখুন', 'Write')}</Btn></div>}</form>
        {rows.length > 0 && <div className="panel"><table className="list"><tbody>{rows.map((r) => { const p = products.find((x) => x.id === r.id); return p && <tr key={r.id}><td><b>{nameOf(p)}</b></td><td className="num"><b>{amountOf(r.counted, p.base)}</b></td><td style={{ width: 50 }}><button type="button" className="icon" aria-label={t('বাদ দিন', 'Remove')} onClick={() => keep(rows.filter((x) => x.id !== r.id))}><Trash size={20} /></button></td></tr>; })}</tbody></table></div>}
        <SaveBar busy={busy} disabled={!rows.length} onSave={send}>{t(`${digits(rows.length)}টির স্টক মিলিয়ে নিন`, `Set the stock of ${rows.length}`)}</SaveBar></>;
}

function Repack() {
    const [from, setFrom] = useState<Product | null>(null);
    const [to, setTo] = useState<Product | null>(null);
    const [a, setA] = useState<number | null>(null);
    const [b, setB] = useState<number | null>(null);
    const [extra, setExtra] = useState<number | null>(null);
    const [uuid, setUuid] = useState(() => crypto.randomUUID());
    const [last, setLast] = useState<{ to: string; to_qty: number; cost: number } | null>(null);
    const [busy, run] = useBusy();
    const save = () => run(async () => {
        const r = await api<{ document: { meta: NonNullable<typeof last> } }>('POST', 'stock/repack', { uuid, from_product_id: from!.id, to_product_id: to!.id, from_qty: a, to_qty: b, extra_cost: extra ?? 0 });
        setLast(r.document.meta); setUuid(crypto.randomUUID()); setA(null); setB(null); setExtra(null); setFrom(null); setTo(null);
        void sync();
    });
    return <>{last && <p className="note">{t(`${last.to} তৈরি হয়েছে, প্রতিটি পড়েছে ${taka(Math.round(last.cost / last.to_qty))}।`, `${last.to}: each cost ${taka(Math.round(last.cost / last.to_qty))}.`)}</p>}
        <div className="panel pad stack"><h2>{t('যা ভাঙলেন', 'What you opened')}</h2><PickProduct label={t('বস্তা বা খোলা মাল', 'Sack or loose goods')} value={from} onValue={setFrom} />{from && <Field label={t('কতটুকু নিলেন', 'How much was used')} hint={t('ঝরে যাওয়া অংশসহ', 'Including what was spilled')}><QtyBox base={from.base} value={a} onValue={setA} /></Field>}</div>
        <div className="panel pad stack"><h2>{t('যা বানালেন', 'What you made')}</h2><PickProduct label={t('প্যাকেট', 'Packet')} value={to} onValue={setTo} />{to && <Field label={t('কয়টি হলো', 'How many')}><QtyBox base={to.base} value={b} onValue={setB} /></Field>}
            <Field label={t('প্যাকেটের খরচ', 'Cost of the bags')} hint={t('ক্যাশ থেকে খরচ হিসেবে কাটা যাবে', 'Taken from the cash drawer')}><Money value={extra} onValue={setExtra} /></Field></div>
        {from && to && from.id === to.id && <p className="red">{t('একই মাল দুইবার বাছা হয়েছে।', 'The same item is chosen twice.')}</p>}
        <SaveBar busy={busy} disabled={!from || !to || from.id === to.id || !a || !b} onSave={save}>{t('প্যাকেট স্টকে তুলুন', 'Add the packets to stock')}</SaveBar></>;
}

function Loss() {
    const [product, setProduct] = useState<Product | null>(null);
    const [kind, setKind] = useState<'damage' | 'shrink'>('damage');
    const [qty, setQty] = useState<number | null>(null);
    const [reason, setReason] = useState('');
    const [uuid, setUuid] = useState(() => crypto.randomUUID());
    const [busy, run] = useBusy();
    const why = kind === 'damage' ? [t('ভেঙে গেছে', 'Broken'), t('পচে গেছে', 'Rotten'), t('মেয়াদ শেষ', 'Expired'), t('পোকা বা ইঁদুর', 'Pests')] : [t('শুকিয়ে কমেছে', 'Dried'), t('মাপে ঘাটতি', 'Lost in weighing'), t('ঝরে গেছে', 'Spilled')];
    const save = () => run(async () => {
        const r = await api<{ document: { meta: { cost: number } } }>('POST', `stock/${kind}`, { uuid, product_id: product!.id, qty, reason: reason || null });
        say(t(`লেখা হয়েছে। ক্ষতি ${taka(r.document.meta.cost)}।`, `Written. Loss ${taka(r.document.meta.cost)}.`));
        setUuid(crypto.randomUUID()); setProduct(null); setQty(null); setReason('');
        void sync();
    });
    return <div className="panel pad stack"><Pick value={kind} onValue={(k) => { setKind(k); setReason(''); }} options={[['damage', t('নষ্ট হয়েছে', 'Damaged')], ['shrink', t('ওজনে কমেছে', 'Weight loss')]]} />
        <PickProduct label={t('কোন মাল', 'Item')} value={product} onValue={(p) => { setProduct(p); setQty(null); }} />
        {product && <Field label={t('কতটুকু', 'How much')}><QtyBox autoFocus className="huge" base={product.base} value={qty} onValue={setQty} /></Field>}
        <Field label={t('কারণ', 'Reason')}><Text value={reason} onValue={setReason} maxLength={190} /></Field><div className="chips">{why.map((w) => <button type="button" key={w} onClick={() => setReason(w)}>{w}</button>)}</div>
        <Btn look="main" big busy={busy} disabled={!product || !qty} onClick={save}>{t('স্টক থেকে বাদ দিন', 'Take it off the stock')}</Btn></div>;
}

/** Goods for another branch. They keep their cost and expiry, and are there at once. */
function MoveGoods() {
    const here = useApp((s) => s.me!.branch);
    const others = here.all.filter((b) => b.id !== here.id);
    const [to, setTo] = useState(others[0].id);
    const [rows, setRows] = useState<{ p: Product; qty: number }[]>([]);
    const [product, setProduct] = useState<Product | null>(null);
    const [qty, setQty] = useState<number | null>(null);
    const [note, setNote] = useState('');
    const [uuid, setUuid] = useState(() => crypto.randomUUID());
    const [busy, run] = useBusy();
    const add = () => { if (product && qty) { setRows([...rows.filter((r) => r.p.id !== product.id), { p: product, qty }]); setProduct(null); setQty(null); } };
    const send = () => run(async () => {
        await api('POST', 'stock/transfer', { uuid, to_branch_id: to, note: note.trim() || null, items: rows.map((r) => ({ product_id: r.p.id, qty: r.qty })) });
        say(t(`${others.find((b) => b.id === to)!.name}-এ পাঠানো হয়েছে।`, `Sent to ${others.find((b) => b.id === to)!.name}.`));
        setRows([]); setNote(''); setUuid(crypto.randomUUID());
        void sync();
    });
    return <><div className="panel pad stack"><p>{t('যাচ্ছে', 'From')} <b>{here.name}</b> {t('থেকে', '')}</p><Pick value={to} onValue={setTo} options={others.map((b) => [b.id, b.name])} label={t('কোন শাখায়', 'To')} />
        <form className="stack" onSubmit={(e) => { e.preventDefault(); add(); }}><PickProduct label={t('কোন মাল', 'Item')} value={product} onValue={(p) => { setProduct(p); setQty(null); }} />{product && <div className="row"><div className="grow"><QtyBox autoFocus base={product.base} value={qty} onValue={setQty} aria-label={t('কত', 'How much')} /></div><Btn look="main" disabled={!qty || qty > product.stock} onClick={add}>{t('লিখুন', 'Add')}</Btn></div>}{product && qty !== null && qty > product.stock && <p className="red">{t('এখানে এত নেই।', 'There is not that much here.')}</p>}</form>
        {rows.length > 0 && <table className="list"><tbody>{rows.map((r) => <tr key={r.p.id}><td><b>{nameOf(r.p)}</b></td><td className="num">{amountOf(r.qty, r.p.base)}</td><td style={{ width: 50 }}><button type="button" className="icon" aria-label={t('বাদ দিন', 'Remove')} onClick={() => setRows(rows.filter((x) => x !== r))}><Trash size={20} /></button></td></tr>)}</tbody></table>}
        <Field label={t('কিছু লেখার থাকলে', 'Note')}><Text value={note} onValue={setNote} maxLength={190} /></Field></div>
        <SaveBar busy={busy} disabled={!rows.length} onSave={send}>{t(`${digits(rows.length)} রকম মাল পাঠান`, `Send ${rows.length} items`)}</SaveBar></>;
}

interface Doc { id: number; type: string; reason: string | null; by: string; at: string; meta: { product?: string; base?: Base; qty?: number; cost?: number; from?: string; to?: string; items?: { difference: number; cost: number }[] } }
function History() {
    const of = useLoad(() => api<{ documents: Doc[] }>('GET', 'stock/documents'), []);
    const name: Record<string, string> = { damage: t('নষ্ট', 'Damaged'), shrink: t('ওজনে কম', 'Weight loss'), repack: t('প্যাকেট করা', 'Repacked'), audit: t('স্টক মেলানো', 'Stock count'), transfer: t('শাখায় পাঠানো', 'Sent to a branch') };
    return <Loaded of={of}>{(d) => (d.documents.length ? <div className="panel"><table className="list"><tbody>{d.documents.map((x) => <tr key={x.id}><td><b>{name[x.type] ?? x.type}</b> <span>{x.type === 'repack' ? `${x.meta.from} → ${x.meta.to}` : x.type === 'transfer' ? `${x.meta.from} → ${x.meta.to}, ${t(`${digits(x.meta.items!.length)} রকম মাল`, `${x.meta.items!.length} items`)}` : x.type === 'audit' ? t(`${digits(x.meta.items!.length)}টি মাল, ${digits(x.meta.items!.filter((i) => i.difference).length)}টিতে অমিল`, `${x.meta.items!.length} items, ${x.meta.items!.filter((i) => i.difference).length} different`) : `${x.meta.product}, ${amountOf(x.meta.qty!, x.meta.base!)}`}</span><div className="soft small">{when(x.at)} · {x.by}{x.reason && ` · ${x.reason}`}</div></td><td className="num">{!['repack', 'audit', 'transfer'].includes(x.type) && x.meta.cost ? <span className="red">{taka(-x.meta.cost)}</span> : ''}</td></tr>)}</tbody></table></div>
        : <Empty icon={<ClockCounterClockwise size={40} />} title={t('এখনো কিছু লেখা হয়নি', 'Nothing written yet')} />)}</Loaded>;
}
