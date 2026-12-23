import { Gift, Plus, Trash } from '@phosphor-icons/react';
import { useState } from 'react';
import { amountOf, baseName, dateOf, digits, plain, taka, todayYmd } from '../domain/format';
import type { OfferKind, OfferRule } from '../domain/offers';
import { mainUnit } from '../domain/scan';
import { t } from '../lib/i18n';
import { kindName } from '../lib/kinds';
import { api, useApp } from '../lib/store';
import { sync } from '../lib/sync';
import type { Offer, Product } from '../lib/types';
import { Box, Btn, Check, DateBox, Empty, Field, Loaded, Money, NumberBox, Pick, say, Text, useBusy, useLoad } from '../ui/kit';
import { nameOf, PickProduct, QtyBox } from './parts';

type Row = Offer & { bills: number; off: number };

/** One line that says what the customer gets. */
function useSay() {
    const products = useApp((s) => s.products);
    const name = (id?: number) => { const p = products.find((x) => x.id === id); return p ? nameOf(p) : '?'; };
    const much = (id: number | undefined, qty: number) => { const p = products.find((x) => x.id === id); return p ? amountOf(qty, p.base) : digits(qty); };
    return ({ kind, rule: r }: { kind: OfferKind; rule: OfferRule }) => {
        const which = r.product_ids?.length ? r.product_ids.map(name).join(', ') : r.category ? kindName(r.category) : t('সব মাল', 'everything');
        if (kind === 'percent') return `${which}: ${plain(r.bp!, 2)}% ${t('কম', 'off')}`;
        if (kind === 'less') { const p = products.find((x) => x.id === r.product_ids?.[0]); return t(`${which}: প্রতি ${p && r.per !== 1 ? baseName(p.base, true) : 'পিসে'} ${taka(r.off!)} কম`, `${which}: ${taka(r.off!)} off per ${p && r.per !== 1 ? baseName(p.base, true) : 'piece'}`) + (r.min_qty ? t(`, অন্তত ${much(r.product_ids?.[0], r.min_qty)} নিলে`, `, from ${much(r.product_ids?.[0], r.min_qty)}`) : ''); }
        if (kind === 'free') return t(`${name(r.product_id)} ${much(r.product_id, r.qty!)} নিলে ${name(r.free_product_id)} ${much(r.free_product_id, r.free_qty!)} ফ্রি`, `Buy ${much(r.product_id, r.qty!)} ${name(r.product_id)}, get ${much(r.free_product_id, r.free_qty!)} ${name(r.free_product_id)} free`);
        return `${r.items!.map((i) => `${name(i.product_id)} ${much(i.product_id, i.qty)}`).join(' + ')} = ${taka(r.price!)}`;
    };
}

export function Offers() {
    const of = useLoad(() => api<{ offers: Row[] }>('GET', 'offers'), []);
    const [open, setOpen] = useState(false);
    const [busy, run] = useBusy();
    const words = useSay();
    const day = todayYmd();
    const over = (o: Offer) => o.ended || (!!o.ends_on && o.ends_on < day);
    const line = (o: Row) => <tr key={o.id}><td><b>{o.name}</b>{o.members_only && <span className="tag"> {t('শুধু মেম্বার', 'Members only')}</span>}{!over(o) && o.starts_on > day && <span className="tag warn"> {t(`${dateOf(o.starts_on)} থেকে`, `From ${dateOf(o.starts_on)}`)}</span>}<div className="small">{words(o)}</div><div className="soft small">{o.ends_on ? t(`${dateOf(o.ends_on)} পর্যন্ত`, `Until ${dateOf(o.ends_on)}`) : t('যতদিন বন্ধ না করেন', 'Until you stop it')}</div></td>
        <td className="num">{o.bills > 0 && <>{t(`${digits(o.bills)}টি বিলে`, `${o.bills} bills`)}<div className="soft small">{t('ছাড়', 'given')} {taka(o.off)}</div></>}</td><td className="num">{!over(o) && <Btn busy={busy} onClick={() => run(async () => { of.setData(await api('POST', `offers/${o.id}/end`)); void sync(); })}>{t('বন্ধ করুন', 'Stop')}</Btn>}</td></tr>;
    return <div className="sheet-page slim"><div className="head"><h1 className="grow">{t('অফার', 'Offers')}</h1><Btn look="main" onClick={() => setOpen(true)}><Plus size={20} />{t('নতুন অফার', 'New offer')}</Btn></div>
        <Loaded of={of}>{({ offers }) => { const now = offers.filter((o) => !over(o)); const old = offers.filter(over); return offers.length ? <>{now.length > 0 ? <div className="panel scroll"><table className="list"><tbody>{now.map(line)}</tbody></table></div> : <p className="soft">{t('এখন কোনো অফার চলছে না।', 'No offer is running.')}</p>}
            {old.length > 0 && <section className="panel scroll"><header><h2>{t('আগের অফার', 'Earlier offers')}</h2></header><table className="list"><tbody>{old.map(line)}</tbody></table></section>}</>
            : <Empty icon={<Gift size={40} />} title={t('এখনো কোনো অফার নেই', 'No offers yet')}><p>{t('একবার লিখে রাখুন, বিক্রির সময় ছাড় নিজে থেকেই হিসাব হবে।', 'Write it once, and the discount is worked out by itself while selling.')}</p></Empty>; }}</Loaded>
        {open && <NewOffer onClose={() => setOpen(false)} onDone={(d) => { of.setData(d); setOpen(false); void sync(); }} />}</div>;
}

function NewOffer({ onClose, onDone }: { onClose: () => void; onDone: (d: { offers: Row[] }) => void }) {
    const categories = useApp((s) => s.categories);
    const products = useApp((s) => s.products);
    const loyal = useApp((s) => !!s.me!.shop.plan?.features.loyalty);
    const [kind, setKind] = useState<OfferKind>('percent');
    const [name, setName] = useState('');
    const [from, setFrom] = useState(todayYmd());
    const [to, setTo] = useState('');
    const [members, setMembers] = useState(false);
    const [on, setOn] = useState<'all' | 'kind' | 'items'>('items');
    const [category, setCategory] = useState(categories[0] ?? '');
    const [items, setItems] = useState<{ p: Product; qty: number | null }[]>([]);
    const [n, setN] = useState<number | null>(null);          // percent, or taka off, or the price of the set
    const [least, setLeast] = useState<number | null>(null);
    const [gift, setGift] = useState<{ p: Product; qty: number | null } | null>(null);
    const [busy, run] = useBusy();
    const words = useSay();
    const reset = (k: OfferKind) => { setKind(k); setItems([]); setN(null); setGift(null); setLeast(null); setOn('items'); };
    const per = items[0]?.p.base === 'pc' ? 1 : 1000;
    const rule = ((): OfferRule | null => {
        if (kind === 'percent') return n && n <= 10000 && (on === 'all' || (on === 'kind' ? category : items.length)) ? { bp: n, ...(on === 'items' ? { product_ids: items.map((i) => i.p.id) } : on === 'kind' ? { category } : {}) } : null;
        if (kind === 'less') return n && items.length ? { off: n, per, product_ids: items.map((i) => i.p.id), ...(least ? { min_qty: least } : {}) } : null;
        if (kind === 'free') return items[0]?.qty && gift?.qty ? { product_id: items[0].p.id, qty: items[0].qty, free_product_id: gift.p.id, free_qty: gift.qty } : null;
        return n && items.length >= 2 && items.every((i) => i.qty) ? { items: items.map((i) => ({ product_id: i.p.id, qty: i.qty! })), price: n } : null;
    })();
    const worth = items.reduce((a, i) => { const u = mainUnit(i.p); return a + Math.round(((i.qty ?? 0) * (u.retail ?? 0)) / u.factor); }, 0);
    const many = kind !== 'free';
    const mixed = kind === 'less' && items.some((i) => (i.p.base === 'pc') !== (items[0].p.base === 'pc'));
    const add = (p: Product | null) => { if (p && !items.some((i) => i.p.id === p.id)) setItems([...items, { p, qty: p.base === 'pc' ? 1 : 1000 }]); };
    const rows = <>{items.map((i) => <div className="row" key={i.p.id}><b className="grow cut">{nameOf(i.p)}</b>{(kind === 'bundle' || kind === 'free') && <div style={{ width: 150 }}><QtyBox base={i.p.base} value={i.qty} onValue={(qty) => setItems(items.map((x) => (x === i ? { ...x, qty } : x)))} aria-label={t('কত', 'How much')} /></div>}<button type="button" className="icon" aria-label={t('বাদ দিন', 'Remove')} onClick={() => setItems(items.filter((x) => x !== i))}><Trash size={20} /></button></div>)}</>;
    return <Box wide title={t('নতুন অফার', 'New offer')} onClose={onClose} foot={<Btn look="main" big busy={busy} disabled={!rule || mixed || !name.trim()} onClick={() => run(async () => { onDone(await api('POST', 'offers', { name: name.trim(), kind, rule, members_only: members, starts_on: from, ends_on: to || null })); say(t('অফার চালু হয়েছে।', 'The offer is on.')); })}>{t('অফার চালু করুন', 'Start the offer')}</Btn>}>
        <Pick value={kind} onValue={reset} options={[['percent', t('% ছাড়', '% off')], ['less', t('দাম কম', 'Lower price')], ['free', t('একটা নিলে একটা ফ্রি', 'Buy and get')], ['bundle', t('কম্বো', 'Combo')]]} />
        {kind === 'percent' && <><Pick value={on} onValue={setOn} options={[['items', t('বাছাই করা মালে', 'Chosen items')], ['kind', t('এক ধরনের সব মালে', 'One kind')], ['all', t('সব মালে', 'Everything')]]} />{on === 'kind' && <select className="input" value={category} onChange={(e) => setCategory(e.target.value)} aria-label={t('ধরন', 'Kind')}>{categories.map((c) => <option key={c} value={c}>{kindName(c)}</option>)}</select>}</>}
        {(kind !== 'percent' || on === 'items') && <>{rows}{(many || !items.length) && <PickProduct label={kind === 'free' ? t('কোন মাল কিনলে', 'When they buy') : t('মাল বাছুন', 'Choose items')} value={null} onValue={add} />}</>}
        {kind === 'free' && (gift ? <Field label={`${t('ফ্রি পাবে', 'They get free')}: ${nameOf(gift.p)}`}><div className="row"><QtyBox base={gift.p.base} value={gift.qty} onValue={(qty) => setGift({ ...gift, qty })} /><button type="button" className="icon" aria-label={t('অন্যটি বাছুন', 'Choose another')} onClick={() => setGift(null)}><Trash size={20} /></button></div></Field>
            : <><PickProduct label={t('কোনটা ফ্রি পাবে', 'What is free')} value={null} onValue={(p) => p && setGift({ p, qty: p.base === 'pc' ? 1 : 1000 })} />{items[0] && <Btn onClick={() => setGift({ p: items[0].p, qty: items[0].p.base === 'pc' ? 1 : 1000 })}>{t('একই মাল ফ্রি', 'The same item')}</Btn>}</>)}
        {kind === 'percent' && <Field label={t('কত শতাংশ ছাড়', 'Percent off')}><NumberBox places={2} unit="%" value={n} onValue={setN} /></Field>}
        {kind === 'less' && <div className="grid2"><Field label={items[0] && per > 1 ? t(`প্রতি ${baseName(items[0].p.base, true)} কত কম`, `Off per ${baseName(items[0].p.base, true)}`) : t('প্রতি পিসে কত কম', 'Off per piece')}><Money value={n} onValue={setN} /></Field>{items[0] && <Field label={t('অন্তত কত নিলে', 'Only from')} hint={t('খালি রাখলে যেকোনো পরিমাণে', 'Empty means any amount')}><QtyBox base={items[0].p.base} value={least} onValue={setLeast} /></Field>}</div>}
        {mixed && <p className="red">{t('ওজনের মাল আর পিসের মাল একসাথে হবে না, আলাদা অফার করুন।', 'Weighed goods and pieces need separate offers.')}</p>}
        {kind === 'bundle' && <Field label={t('একসাথে নিলে দাম', 'Price of the set')} hint={worth > 0 ? t(`আলাদা কিনলে ${taka(worth)}`, `${taka(worth)} when bought one by one`) : undefined}><Money value={n} onValue={setN} /></Field>}
        {rule && kind === 'bundle' && n! >= worth && worth > 0 && <p className="red">{t('কম্বোর দাম আলাদা দামের চেয়ে কম নয়।', 'The set is not cheaper than its parts.')}</p>}
        <Field label={t('অফারের নাম', 'Name of the offer')}><Text value={name} onValue={setName} maxLength={120} placeholder={t('যেমন: রমজানের অফার', 'For example: Ramadan offer')} /></Field>
        <div className="grid2"><Field label={t('শুরু', 'From')}><DateBox value={from} min={todayYmd()} onValue={(d) => d && setFrom(d)} /></Field><Field label={t('শেষ দিন', 'Last day')} hint={t('না দিলে নিজে বন্ধ করা পর্যন্ত', 'Empty runs until you stop it')}><DateBox value={to} min={from} onValue={setTo} /></Field></div>
        {loyal && <Check on={members} onValue={setMembers}>{t('শুধু মেম্বার কার্ড থাকলে', 'Only with a member card')}</Check>}
        {rule && products.length > 0 && <p className="note">{words({ kind, rule })}</p>}
    </Box>;
}
