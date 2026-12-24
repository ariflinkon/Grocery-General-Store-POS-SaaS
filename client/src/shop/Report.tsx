import { ChartBar, DownloadSimple, Package } from '@phosphor-icons/react';
import { type ReactNode, useState } from 'react';
import { amountOf, type Base, dateOf, digits, monthOf, plain, taka, todayYmd, when } from '../domain/format';
import { t } from '../lib/i18n';
import { kindName } from '../lib/kinds';
import { api, can, useApp } from '../lib/store';
import { type Cell, saveTable } from '../lib/xlsx';
import { Btn, DateBox, Empty, Loaded, Pick, useLoad } from '../ui/kit';
import { Ask } from './Ask';
import { Audit } from './Notices';
import { nameOf, Tabs } from './parts';

type Key = 'bills' | 'sold' | 'returned' | 'net' | 'cost' | 'lost' | 'expense' | 'other' | 'profit' | 'due_given' | 'due_received';
type Day = { date: string } & Record<Key, number>;
interface Item { id: number; name_bn: string; name_en: string | null; base: Base; category: string | null; qty: number; net: number; cost: number; lost: number; profit: number; stock: number; stock_cost: number; idle: number | null; age: number | null }

export function Report({ tab = '' }: { tab?: string }) {
    const vat = useApp((s) => s.me!.shop.settings.vat);
    const ai = useApp((s) => !!s.me!.ai);
    const all: [string, string][] = [['', t('লাভ-ক্ষতি', 'Profit and loss')], ['goods', t('কোন মালে কত লাভ', 'By item')], ['moving', t('কোনটা চলে, কোনটা পড়ে থাকে', 'Fast and slow goods')], ['people', t('কে কত বেচলেন', 'By seller')],
        ...(vat ? [['vat', 'VAT']] as [string, string][] : []), ...(ai ? [['ask', t('জিজ্ঞেস করুন', 'Ask')]] as [string, string][] : []), ...(can('settings') ? [['log', t('কে কী করেছে', 'Who did what')]] as [string, string][] : [])];
    const here = all.some(([k]) => k === tab) ? tab : '';
    return <div className="sheet-page"><h1>{t('হিসাব', 'Reports')}</h1><Tabs at="report" here={here} all={all} />
        {here === 'ask' ? <Ask /> : here === 'log' ? <Audit /> : <Ranged key={here}>{(q, from, to) => ({ '': <ProfitLoss q={q} from={from} to={to} />, goods: <ByItem q={q} name={`${from}_${to}`} />, moving: <Moving q={q} from={from} to={to} />, people: <People q={q} />, vat: <Vat q={q} name={`${from}_${to}`} /> })[here]}</Ranged>}</div>;
}

/** From when to when, and which branch. Every table below reads the same choice. */
function Ranged({ children }: { children: (query: string, from: string, to: string) => ReactNode }) {
    const branches = useApp((s) => s.me!.branch.all);
    const first = todayYmd().slice(0, 8) + '01';
    const [from, setFrom] = useState(todayYmd(-29));
    const [to, setTo] = useState(todayYmd());
    const [branch, setBranch] = useState(0);
    const span = to === todayYmd() ? (from === todayYmd(-6) ? 'week' : from === todayYmd(-29) ? 'thirty' : from === first ? 'month' : '') : '';
    return <><div className="row wrap"><Pick value={span} onValue={(k) => { setTo(todayYmd()); setFrom(k === 'week' ? todayYmd(-6) : k === 'month' ? first : todayYmd(-29)); }} options={[['week', t('৭ দিন', '7 days')], ['thirty', t('৩০ দিন', '30 days')], ['month', t('এই মাস', 'This month')]]} />
        <div className="row"><DateBox value={from} max={to} label={t('শুরু', 'From')} onValue={(d) => d && setFrom(d)} /><DateBox value={to} min={from} max={todayYmd()} label={t('শেষ', 'To')} onValue={(d) => d && setTo(d)} /></div>
        {branches.length > 1 && <select className="input" style={{ width: 'auto' }} value={branch} onChange={(e) => setBranch(+e.target.value)} aria-label={t('শাখা', 'Branch')}><option value={0}>{t('সব শাখা', 'All branches')}</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>}</div>
        {children(`from=${from}&to=${to}${branch ? `&branch=${branch}` : ''}`, from, to)}</>;
}

const Save = ({ onSave }: { onSave: () => void }) => <Btn onClick={onSave}><DownloadSimple size={20} />Excel</Btn>;
const tk = (paisa: number) => paisa / 100;      // Excel gets taka
const none = () => <Empty icon={<ChartBar size={40} />} title={t('এই সময়ে কোনো বিক্রি নেই', 'No sales in this period')} />;

function ProfitLoss({ q, from, to }: { q: string; from: string; to: string }) {
    const long = (Date.parse(to) - Date.parse(from)) / 864e5 > 92;
    const [by, setBy] = useState<'days' | 'months'>('days');
    const kind = long ? 'months' : by;
    const of = useLoad(() => api<{ days?: Day[]; months?: Day[] }>('GET', `reports/${kind}?${q}`), [q, kind]);
    const name = (d: string) => (kind === 'months' ? monthOf(d.slice(0, 7)) : dateOf(d));
    return <Loaded of={of}>{(d) => {
        const days = d[kind] ?? [];
        const sum = (k: Key) => days.reduce((a, x) => a + x[k], 0);
        const rows = [...days].reverse().filter((x) => x.bills || x.returned || x.expense || x.lost || x.due_received || x.cost || x.other);
        const row = (label: string, v: number, end = false) => <div className={end ? 'end' : ''}><span>{label}</span><b className={end && v < 0 ? 'red' : ''}>{taka(v)}</b></div>;
        const save = () => saveTable(`${t('লাভ-ক্ষতি', 'Profit')} ${from} ${to}`, [[t('তারিখ', 'Date'), t('বিল', 'Bills'), t('বিক্রি', 'Sales'), t('কেনা দাম', 'Cost'), t('ক্ষতি', 'Lost'), t('খরচ', 'Expense'), t('লাভ', 'Profit'), t('বাকি দিলেন', 'Due given'), t('আদায়', 'Received')], ...[...rows].reverse().map((x): Cell[] => [x.date, x.bills, tk(x.net), tk(x.cost), tk(x.lost), tk(x.expense), tk(x.profit), tk(x.due_given), tk(x.due_received)])]);
        return rows.length ? <><div className="panel pad" style={{ maxWidth: 560 }}><div className="settle">
            {row(t(`বিক্রি, ${digits(sum('bills'))}টি বিল`, `Sales, ${sum('bills')} bills`), sum('sold'))}{sum('returned') > 0 && row(t('ফেরত নেওয়া মাল', 'Returned goods'), -sum('returned'))}{row(t('বিক্রি হওয়া মালের কেনা দাম', 'What those goods cost'), -sum('cost'))}{sum('lost') !== 0 && row(t('নষ্ট ও ঘাটতি', 'Damage and loss'), -sum('lost'))}{sum('expense') > 0 && row(t('খরচ', 'Expenses'), -sum('expense'))}{sum('other') !== 0 && row(t('ডেলিভারি চার্জ ও অন্যান্য', 'Delivery charges and other'), sum('other'))}{row(sum('profit') < 0 ? t('ক্ষতি', 'Loss') : t('লাভ', 'Profit'), sum('profit'), true)}</div></div>
            <div className="row">{!long && <Pick value={by} onValue={setBy} options={[['days', t('দিন ধরে', 'By day')], ['months', t('মাস ধরে', 'By month')]]} />}<span className="grow" /><Save onSave={save} /></div>
            <div className="panel scroll"><table className="list"><thead><tr><th>{kind === 'months' ? t('মাস', 'Month') : t('তারিখ', 'Date')}</th><th className="num">{t('বিল', 'Bills')}</th><th className="num">{t('বিক্রি', 'Sold')}</th><th className="num no-phone">{t('কেনা দাম', 'Cost')}</th><th className="num no-phone">{t('ক্ষতি', 'Lost')}</th><th className="num no-phone">{t('খরচ', 'Expense')}</th><th className="num">{t('লাভ', 'Profit')}</th><th className="num no-phone">{t('বাকি দিলেন', 'Due given')}</th><th className="num no-phone">{t('আদায়', 'Received')}</th></tr></thead>
                <tbody>{rows.map((x) => <tr key={x.date}><td className="nowrap">{name(x.date)}</td><td className="num">{digits(x.bills)}</td><td className="num">{taka(x.net)}</td><td className="num no-phone">{taka(x.cost)}</td><td className="num no-phone">{x.lost ? taka(x.lost) : ''}</td><td className="num no-phone">{x.expense ? taka(x.expense) : ''}</td><td className={`num money ${x.profit < 0 ? 'red' : ''}`}>{taka(x.profit)}</td><td className="num no-phone">{x.due_given ? taka(x.due_given) : ''}</td><td className="num no-phone">{x.due_received ? taka(x.due_received) : ''}</td></tr>)}</tbody></table></div>
            <p className="soft small">{t('লাভ হিসাব হয় প্রতিটি মালের আসল কেনা দাম থেকে। কেনা দাম না লেখা মালের খরচ শূন্য ধরা হয়।', 'Profit uses the real cost of each batch. Goods without a written cost count as zero cost.')}</p></> : none();
    }}</Loaded>;
}

function ByItem({ q, name }: { q: string; name: string }) {
    const of = useLoad(() => api<{ products: Item[] }>('GET', `reports/products?${q}`), [q]);
    const [by, setBy] = useState<'item' | 'kind'>('item');
    const [low, setLow] = useState(false);
    return <Loaded of={of}>{({ products }) => {
        const sold = products.filter((p) => p.net || p.lost);
        const kinds = new Map<string, Sums>();
        for (const p of sold) { const k = p.category ?? ''; const s = kinds.get(k) ?? { net: 0, cost: 0, lost: 0, profit: 0 }; kinds.set(k, { net: s.net + p.net, cost: s.cost + p.cost, lost: s.lost + p.lost, profit: s.profit + p.profit }); }
        const rows = (by === 'item' ? sold.map((p) => ({ ...p, key: String(p.id), name: nameOf(p), amount: amountOf(p.qty, p.base) })) : [...kinds].map(([k, s]) => ({ ...s, key: k, name: k ? kindName(k) : t('ধরন লেখা নেই', 'No kind'), amount: '' }))).sort((a, b) => (low ? a.profit - b.profit : b.profit - a.profit));
        const save = () => saveTable(`${t('মাল ধরে লাভ', 'Profit by item')} ${name}`, [[t('নাম', 'Name'), t('বিক্রি', 'Quantity'), t('টাকা', 'Taka'), t('কেনা দাম', 'Cost'), t('ক্ষতি', 'Lost'), t('লাভ', 'Profit')], ...rows.map((r): Cell[] => [r.name, r.amount, tk(r.net), tk(r.cost), tk(r.lost), tk(r.profit)])]);
        return rows.length ? <><div className="row wrap"><Pick value={by} onValue={setBy} options={[['item', t('মাল ধরে', 'By item')], ['kind', t('ধরন ধরে', 'By kind')]]} /><Pick value={low ? 1 : 0} onValue={(v) => setLow(!!v)} options={[[0, t('বেশি লাভ আগে', 'Most profit first')], [1, t('কম লাভ আগে', 'Least first')]]} /><span className="grow" /><Save onSave={save} /></div>
            <div className="panel scroll"><table className="list"><thead><tr><th>{by === 'item' ? t('মাল', 'Item') : t('ধরন', 'Kind')}</th>{by === 'item' && <th className="num no-phone">{t('কত বেচলেন', 'Sold')}</th>}<th className="num">{t('বিক্রি', 'Taka')}</th><th className="num no-phone">{t('কেনা দাম', 'Cost')}</th><th className="num no-phone">{t('ক্ষতি', 'Lost')}</th><th className="num">{t('লাভ', 'Profit')}</th><th className="num no-phone">{t('১০০ টাকায়', 'Per ৳100')}</th></tr></thead>
                <tbody>{rows.slice(0, 500).map((r) => <tr key={r.key}><td><b>{r.name}</b>{by === 'item' && <div className="soft small only-phone">{r.amount}</div>}</td>{by === 'item' && <td className="num no-phone">{r.amount}</td>}<td className="num">{taka(r.net)}</td><td className="num no-phone">{taka(r.cost)}</td><td className="num no-phone">{r.lost ? taka(r.lost) : ''}</td><td className={`num money ${r.profit < 0 ? 'red' : ''}`}>{taka(r.profit)}</td><td className="num soft no-phone">{r.net > 0 ? taka(Math.round((r.profit * 100) / r.net) * 100) : ''}</td></tr>)}</tbody>
                <tfoot><tr><td>{t('মোট', 'Total')}</td>{by === 'item' && <td className="no-phone" />}<td className="num">{taka(rows.reduce((a, r) => a + r.net, 0))}</td><td className="num no-phone">{taka(rows.reduce((a, r) => a + r.cost, 0))}</td><td className="num no-phone">{taka(rows.reduce((a, r) => a + r.lost, 0))}</td><td className="num">{taka(rows.reduce((a, r) => a + r.profit, 0))}</td><td className="no-phone" /></tr></tfoot></table></div>
            <p className="soft small">{t('দোকান ভাড়া, বেতনের মতো খরচ এখানে বাদ যায়নি, সেগুলো “লাভ-ক্ষতি”তে আছে।', 'Rent, pay and other expenses are not taken off here. They are under “Profit and loss”.')}</p></> : none();
    }}</Loaded>;
}
type Sums = Record<'net' | 'cost' | 'lost' | 'profit', number>;

/** Dead: in the shop for a month and nobody bought it for a month. Slow: what is left lasts more than two months. */
function Moving({ q, from, to }: { q: string; from: string; to: string }) {
    const of = useLoad(() => api<{ products: Item[] }>('GET', `reports/products?${q}`), [q]);
    const [show, setShow] = useState<'fast' | 'slow' | 'dead'>('fast');
    const span = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;
    return <Loaded of={of}>{({ products }) => {
        const lasts = (p: Item) => (p.qty > 0 ? Math.round((Math.max(0, p.stock) * span) / p.qty) : null);
        const kindOf = (p: Item) => (p.stock > 0 && (p.idle ?? p.age ?? 0) >= 30 ? 'dead' : p.qty <= 0 || lasts(p)! > 60 ? (p.stock > 0 ? 'slow' : '') : 'fast');
        const rows = products.filter((p) => kindOf(p) === show).sort((a, b) => (show === 'fast' ? b.net - a.net : b.stock_cost - a.stock_cost));
        const tied = rows.reduce((a, p) => a + p.stock_cost, 0);
        return <><div className="row wrap"><Pick value={show} onValue={setShow} options={[['fast', t('ভালো চলে', 'Fast')], ['slow', t('ধীরে চলে', 'Slow')], ['dead', t('পড়ে আছে', 'Not moving')]]} /><span className="grow" />{rows.length > 0 && <Save onSave={() => saveTable(`${t('মালের গতি', 'Goods')} ${from} ${to}`, [[t('মাল', 'Item'), t('বিক্রি', 'Sold'), t('স্টক', 'Stock'), t('কত দিন চলবে', 'Lasts days'), t('শেষ বিক্রি কত দিন আগে', 'Days since last sale'), t('আটকে আছে টাকা', 'Money in stock')], ...rows.map((p): Cell[] => [nameOf(p), amountOf(p.qty, p.base), amountOf(p.stock, p.base), lasts(p), p.idle, tk(p.stock_cost)])])} />}</div>
            <p className="soft">{{ fast: t('এগুলো যেন ফুরিয়ে না যায়।', 'Do not run out of these.'), slow: t('যা আছে তাতে দুই মাসের বেশি চলবে। আপাতত কম তুলুন।', 'What you have lasts more than two months. Buy less for now.'), dead: t('এক মাসে একটিও বিক্রি হয়নি। কম দামে ছাড়ুন বা সাপ্লায়ারকে ফেরত দিন।', 'Not one sold in a month. Sell them cheaper or give them back.') }[show]}{show !== 'fast' && tied > 0 && <> {t('আটকে আছে', 'Money tied up:')} <b>{taka(tied)}</b></>}</p>
            {rows.length ? <div className="panel scroll"><table className="list"><thead><tr><th>{t('মাল', 'Item')}</th><th className={show === 'dead' ? 'num' : 'num no-phone'}>{show === 'dead' ? t('শেষ বিক্রি', 'Last sold') : t('বিক্রি', 'Sold')}</th><th className="num">{t('স্টক', 'Stock')}</th>{show !== 'dead' && <th className="num">{t('চলবে', 'Lasts')}</th>}<th className="num no-phone">{t('আটকে আছে', 'Money in it')}</th></tr></thead>
                <tbody>{rows.slice(0, 300).map((p) => { const d = lasts(p); return <tr key={p.id}><td><b>{nameOf(p)}</b></td><td className={show === 'dead' ? 'num' : 'num no-phone'}>{show === 'dead' ? (p.idle === null ? t('কখনো না', 'Never') : t(`${digits(p.idle)} দিন আগে`, `${p.idle} days ago`)) : amountOf(p.qty, p.base)}</td><td className={`num ${p.stock <= 0 ? 'red' : ''}`}>{amountOf(p.stock, p.base)}</td>{show !== 'dead' && <td className={`num ${d !== null && d <= 3 ? 'red' : ''}`}>{d === null ? '—' : t(`${digits(d)} দিন`, `${d} days`)}</td>}<td className="num no-phone">{taka(p.stock_cost)}</td></tr>; })}</tbody></table></div>
                : <Empty icon={<Package size={40} />} title={show === 'dead' ? t('পড়ে থাকা কোনো মাল নেই', 'Nothing is standing still') : t('এমন কোনো মাল নেই', 'Nothing like this')} />}</>;
    }}</Loaded>;
}

function People({ q }: { q: string }) {
    const of = useLoad(() => api<{ sellers: { name: string; bills: number; sold: number; voids: number; discount: number }[] }>('GET', `reports/sellers?${q}`), [q]);
    return <Loaded of={of}>{({ sellers }) => (sellers.length ? <div className="panel scroll"><table className="list"><thead><tr><th>{t('নাম', 'Name')}</th><th className="num">{t('বিল', 'Bills')}</th><th className="num">{t('বিক্রি', 'Sold')}</th><th className="num">{t('ছাড় দিয়েছেন', 'Discounts')}</th><th className="num">{t('বাতিল', 'Cancelled')}</th></tr></thead><tbody>{sellers.map((s) => <tr key={s.name}><td><b>{s.name}</b></td><td className="num">{digits(s.bills)}</td><td className="num money">{taka(s.sold)}</td><td className="num">{taka(s.discount)}</td><td className={`num ${s.voids ? 'red' : ''}`}>{digits(s.voids)}</td></tr>)}</tbody></table></div> : none())}</Loaded>;
}

function Vat({ q, name }: { q: string; name: string }) {
    const of = useLoad(() => api<{ rates: { bp: number; net: number; vat: number }[]; bills: { memo_no: string; sold_at: string; customer: string | null; buyer_bin: string | null; total: number; vat: number }[] }>('GET', `reports/vat?${q}`), [q]);
    return <Loaded of={of}>{({ rates, bills }) => (rates.length ? <><div className="row"><span className="grow soft">{t(`${digits(bills.length)}টি বিল`, `${bills.length} bills`)}</span><Save onSave={() => saveTable(`VAT ${name}`, [[t('মেমো', 'Memo'), t('তারিখ', 'Date'), t('ক্রেতা', 'Buyer'), 'BIN', t('VAT ছাড়া দাম', 'Without VAT'), 'VAT', t('মোট', 'Total')], ...bills.map((b): Cell[] => [b.memo_no, when(b.sold_at), b.customer, b.buyer_bin, tk(b.total - b.vat), tk(b.vat), tk(b.total)])])} /></div>
        <div className="panel scroll"><table className="list"><thead><tr><th>{t('VAT-এর হার', 'Rate')}</th><th className="num">{t('VAT ছাড়া বিক্রি', 'Sales without VAT')}</th><th className="num">VAT</th><th className="num">{t('মোট', 'Total')}</th></tr></thead><tbody>{rates.map((r) => <tr key={r.bp}><td>{plain(r.bp, 2)}%</td><td className="num">{taka(r.net - r.vat)}</td><td className="num money">{taka(r.vat)}</td><td className="num">{taka(r.net)}</td></tr>)}</tbody>
            <tfoot><tr><td>{t('মোট', 'Total')}</td><td className="num">{taka(rates.reduce((a, r) => a + r.net - r.vat, 0))}</td><td className="num">{taka(rates.reduce((a, r) => a + r.vat, 0))}</td><td className="num">{taka(rates.reduce((a, r) => a + r.net, 0))}</td></tr></tfoot></table></div><p className="soft small">{t('ফেরত নেওয়া মালের VAT বাদ দেওয়া আছে। রিটার্ন জমার আগে আপনার VAT পরামর্শককে দেখিয়ে নিন।', 'VAT of returned goods is taken off. Show this to your VAT adviser before you file.')}</p></> : none())}</Loaded>;
}
