import { IdentificationCard, LinkSimple, ListChecks, Plus, Printer, Trash, WhatsappLogo } from '@phosphor-icons/react';
import { useState } from 'react';
import { dateOf, digits, latin, monthOf, qtyOf, taka, todayYmd, when } from '../domain/format';
import { priceFor } from '../domain/scan';
import { linkText, statementText, waLink } from '../domain/share';
import { t } from '../lib/i18n';
import { printStatement } from '../lib/prints';
import { fillCart } from '../lib/sell';
import { api, can, get, useApp, usePending } from '../lib/store';
import type { Customer, ListItem, Product, StandingList, Statement } from '../lib/types';
import { sync } from '../lib/sync';
import { Box, Btn, DateBox, Empty, Field, go, Loaded, NumberBox, Pick, say, Text, useBusy, useLoad } from '../ui/kit';
import { EditCustomer, Receive } from './Due';
import { phoneOf, remind } from './DueMore';
import { SendAuto } from './Messages';
import { nameOf, PickProduct, QtyBox } from './parts';

interface Entry { id: number; type: string; amount: number; balance: number; sale_id: number | null; memo_no: string | null; note: string | null; at: string }
interface Book { customer: Customer; entries: Entry[]; link: string | null; lists: StandingList[] }

const entryName = (e: { type: string; memo_no: string | null }) => (({ opening: t('আগের খাতার বাকি', 'From the old book'), sale: `${t('মেমো', 'Memo')} ${e.memo_no}`, sale_void: `${t('বাতিল', 'Cancelled')} ${e.memo_no}`, return: t('মাল ফেরত', 'Goods returned'), receive: t('টাকা দিলেন', 'Paid') }) as Record<string, string>)[e.type] ?? e.type;
const day = (at: string) => dateOf(at).replace(/[,\s]*(\d{4}|[০-৯]{4})$/, '');

/** One customer's page of the due book. */
export function Page({ customer: c }: { customer: Customer }) {
    const share = useApp((s) => s.me!.share);
    const pending = usePending().due.get(c.uuid) ?? 0;
    const [open, setOpen] = useState<'' | 'receive' | 'edit' | 'month' | 'link' | StandingList | 'list' | 'card'>('');
    const loyal = useApp((s) => !!s.me!.shop.plan?.features.loyalty);
    const book = useLoad(() => (c.id ? api<Book>('GET', `customers/${c.id}`) : Promise.reject(new Error())), [c.id], c.due);
    const due = c.due + pending;
    const link = book.data?.link ?? null;
    return <div className="sheet-page slim">
        <a href="#/due">{t('← খাতার সূচি', '← The whole book')}</a>
        <div className="head"><div className="grow"><h1>{c.name}</h1><span className="soft">{[phoneOf(c.phone), c.address].filter(Boolean).join(' · ')}</span></div><Btn look="bare" onClick={() => setOpen('edit')}>{t('ঠিক করুন', 'Edit')}</Btn></div>
        <div className="sum-big"><span>{due > 0 ? t('বাকি আছে', 'Owes') : t('কোনো বাকি নেই', 'Owes nothing')}{c.credit_limit !== null && <small className="soft"> {t(`সীমা ${taka(c.credit_limit)}`, `limit ${taka(c.credit_limit)}`)}</small>}</span><b className={due > 0 ? 'red' : ''}>{taka(due)}</b></div>
        {due > 0 && <div className="row wrap twin"><Btn look="go" big className="grow" onClick={() => setOpen('receive')}>{t('টাকা পেলাম', 'Received money')}</Btn>{share && <Btn big onClick={() => remind(c, due, link)}><WhatsappLogo size={24} />{t('WhatsApp-এ তাগাদা', 'Remind on WhatsApp')}</Btn>}<SendAuto kind="due" customer_id={c.id} /></div>}
        {pending > 0 && <p className="note">{t(`${taka(pending)} এখনো জমা হয়নি, ইন্টারনেট এলে খাতায় উঠবে।`, `${taka(pending)} is not sent yet and will be written when there is internet.`)}</p>}
        <div className="row wrap"><Btn onClick={() => setOpen('month')}><Printer size={20} />{t('মাসের বিল', 'Bill of the month')}</Btn><Btn onClick={() => setOpen('link')}><LinkSimple size={20} />{t('কাস্টমারের লিংক', 'Link for the customer')}</Btn><Btn onClick={() => setOpen('list')}><ListChecks size={20} />{t('মাসিক ফর্দ', 'Monthly list')}</Btn>{loyal && <Btn onClick={() => setOpen('card')}><IdentificationCard size={20} />{c.member_no ? t(`কার্ড ${digits(c.member_no)}`, `Card ${c.member_no}`) : t('মেম্বার কার্ড', 'Member card')}{c.points > 0 && ` · ${t(`${digits(c.points)} পয়েন্ট`, `${c.points} points`)}`}</Btn>}</div>
        <Loaded of={book}>{(d) => <>
            {d.lists.length > 0 && <div className="panel"><table className="list"><tbody>{d.lists.map((l) => <tr key={l.id}><td><b>{l.name}</b><div className="soft small">{t(`${digits(l.items.length)} রকম মাল`, `${l.items.length} items`)}</div></td><td className="num"><Btn look="bare" onClick={() => setOpen(l)}>{t('দেখুন', 'Open')}</Btn><Btn look="go" onClick={() => billFrom(c, l.items)}>{t('বিল করুন', 'Make the bill')}</Btn></td></tr>)}</tbody></table></div>}
            {d.entries.length ? <div className="khata">
                <div className="rule top"><span>{t('তারিখ', 'Date')}</span><span>{t('বিবরণ', 'What')}</span><span className="num given">{t('বাকি নিলেন', 'Took')}</span><span className="num given">{t('দিলেন', 'Paid')}</span><span className="num only-phone">{t('টাকা', 'Taka')}</span><span className="num">{t('রইল', 'Left')}</span></div>
                {[...d.entries].reverse().map((e) => <div className="rule" key={e.id}><span title={when(e.at)}>{day(e.at)}</span><div>{e.sale_id ? <a href={`#/bills/${e.sale_id}`} style={{ color: 'inherit' }}>{entryName(e)}</a> : entryName(e)}{e.note && <span className="soft small"> · {e.note}</span>}</div><span className="num given">{e.amount > 0 ? taka(e.amount) : ''}</span><span className="num given">{e.amount < 0 ? taka(-e.amount) : ''}</span><span className={`num only-phone ${e.amount < 0 ? 'paid' : ''}`}>{e.amount < 0 ? taka(e.amount) : `+${taka(e.amount)}`}</span><span className="num">{taka(e.balance)}</span></div>)}
            </div> : <Empty title={t('এই পাতায় এখনো কিছু লেখা নেই', 'Nothing on this page yet')} />}
            {open === 'link' && <LinkBox customer={c} link={d.link} onLink={(l) => book.setData({ ...d, link: l })} onClose={() => setOpen('')} />}
            {(open === 'list' || typeof open === 'object') && <ListBox customer={c} list={typeof open === 'object' ? open : null} onClose={() => setOpen('')} onDone={(lists) => { book.setData({ ...d, lists }); setOpen(''); }} />}
        </>}</Loaded>
        {open === 'receive' && <Receive customer={c} due={c.due} onClose={() => setOpen('')} />}
        {open === 'edit' && <EditCustomer customer={c} onClose={() => setOpen('')} onDone={() => setOpen('')} />}
        {open === 'card' && <Card customer={c} onClose={() => setOpen('')} />}
        {open === 'month' && <Month customer={c} link={link} onClose={() => setOpen('')} />}
    </div>;
}

interface PointBook { member_no: string | null; member_until: string | null; points: number; entries: { id: number; type: string; points: number; note: string | null; at: string }[] }
function Card({ customer: c, onClose }: { customer: Customer; onClose: () => void }) {
    const s = useApp((x) => x.me!.shop.settings);
    const of = useLoad(() => api<PointBook>('GET', `customers/${c.id}/points`), [c.id]);
    const [no, setNo] = useState('');
    const [until, setUntil] = useState(c.member_until ?? '');
    const [n, setN] = useState<number | null>(null);
    const [less, setLess] = useState(false);
    const [why, setWhy] = useState('');
    const [busy, run] = useBusy();
    const put = (path: string, body: object) => run(async () => { of.setData(await api('POST', `customers/${c.id}/${path}`, body)); setN(null); setWhy(''); void sync(); });
    const names: Record<string, string> = { earn: t('কেনাকাটায়', 'From a bill'), use: t('খরচ করেছেন', 'Used'), void: t('বিল বাতিল', 'Bill cancelled'), return: t('মাল ফেরত', 'Goods returned'), adjust: t('হাতে ঠিক করা', 'Corrected') };
    return <Box title={t('মেম্বার কার্ড ও পয়েন্ট', 'Member card and points')} onClose={onClose}><Loaded of={of}>{(d) => <>
        {d.member_no ? <><div className="sum-big"><span>{t('কার্ড নম্বর', 'Card number')}{d.member_until && <small className={d.member_until < todayYmd() ? 'red' : 'soft'}> {t(`${dateOf(d.member_until)} পর্যন্ত`, `until ${dateOf(d.member_until)}`)}</small>}</span><b>{digits(d.member_no)}</b></div>
            <div className="row" style={{ alignItems: 'end' }}><div className="grow"><Field label={t('কবে পর্যন্ত', 'Valid until')} hint={t('খালি মানে সবসময়', 'Empty means always')}><DateBox value={until} min={todayYmd()} onValue={setUntil} /></Field></div><Btn busy={busy} onClick={() => put('member', { member: true, member_no: d.member_no, member_until: until || null })}>{t('রাখুন', 'Save')}</Btn><Btn look="bad" busy={busy} onClick={() => put('member', { member: false })}>{t('কার্ড বন্ধ', 'End')}</Btn></div></>
            : <><p>{t('কার্ড থাকলে শুধু মেম্বারদের অফার পাবেন। বিক্রির সময় কার্ডের নম্বর লিখলে বা স্ক্যান করলে নাম চলে আসবে।', 'Members get the member offers. Typing or scanning the card while selling brings up the name.')}</p><div className="row" style={{ alignItems: 'end' }}><div className="grow"><Field label={t('কার্ড নম্বর', 'Card number')} hint={t('খালি রাখলে নিজে থেকে বসবে', 'Empty gives the next free number')}><Text inputMode="numeric" value={no} onValue={setNo} maxLength={20} /></Field></div><Btn look="main" busy={busy} disabled={no !== '' && !/^\d{4,20}$/.test(latin(no))} onClick={() => put('member', { member: true, member_no: latin(no) || null, member_until: null })}>{t('মেম্বার করুন', 'Make a member')}</Btn></div></>}
        {(s.points || d.points !== 0) && <div className="sum-big"><span>{t('পয়েন্ট', 'Points')} <small className="soft">{taka(d.points * s.point_value)}</small></span><b>{digits(d.points)}</b></div>}
        {can('approve') && s.points && <details><summary>{t('হাতে পয়েন্ট ঠিক করুন', 'Correct the points')}</summary><div className="stack" style={{ paddingTop: 12 }}><Pick value={less ? 1 : 0} onValue={(v) => setLess(!!v)} options={[[0, t('যোগ', 'Add')], [1, t('বাদ', 'Take off')]]} /><div className="grid2"><Field label={t('কত পয়েন্ট', 'Points')}><NumberBox places={0} value={n} onValue={setN} /></Field><Field label={t('কেন', 'Why')}><Text value={why} onValue={setWhy} maxLength={190} /></Field></div><Btn busy={busy} disabled={!n || !why.trim()} onClick={() => put('points', { points: less ? -n! : n, note: why.trim() })}>{t('রাখুন', 'Save')}</Btn></div></details>}
        {d.entries.length > 0 && <table className="list"><tbody>{d.entries.map((e) => <tr key={e.id}><td>{names[e.type] ?? e.type}{e.note && ` · ${e.note}`}<div className="soft small">{when(e.at)}</div></td><td className={`num ${e.points < 0 ? 'red' : ''}`}><b>{e.points > 0 ? '+' : '−'}{digits(Math.abs(e.points))}</b></td></tr>)}</tbody></table>}</>}</Loaded></Box>;
}

const billFrom = (c: Customer, items: ListItem[]) => {
    void fillCart(items, { uuid: c.uuid, name: c.name, phone: c.phone }, c.tier).then((missing) => {
        if (missing.length) say(t(`দাম বা মাল নেই: ${missing.join(', ')}`, `No price or not found: ${missing.join(', ')}`), true);
        go('pos');
    });
};

const shiftMonth = (ym: string, by: number) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7); };

/** The month with every item: on the screen, on paper and as a message. */
function Month({ customer: c, link, onClose }: { customer: Customer; link: string | null; onClose: () => void }) {
    const share = useApp((s) => s.me!.share);
    const now = todayYmd().slice(0, 7);
    const [month, setMonth] = useState(now);
    const of = useLoad(() => api<{ statement: Statement }>('GET', `customers/${c.id}/statement?month=${month}`), [month]);
    const s = of.data?.statement;
    const send = () => { void api('POST', 'shared', { kind: 'statement' }).catch(() => {}); window.open(waLink(statementText(get().me!.shop.name, c.name, s!, link), c.phone), '_blank', 'noopener'); };
    return <Box wide title={t(`${c.name}, মাসের বিল`, `${c.name}, bill of the month`)} onClose={onClose} foot={<><Btn disabled={!s} onClick={() => void printStatement(get().me!.shop, c, s!)}><Printer size={22} />{t('প্রিন্ট', 'Print')}</Btn>{share && <Btn look="main" disabled={!s} onClick={send}><WhatsappLogo size={22} />{t('WhatsApp-এ শেয়ার', 'WhatsApp')}</Btn>}<SendAuto kind="statement" customer_id={c.id} month={month} /></>}>
        <div className="row"><Btn onClick={() => setMonth(shiftMonth(month, -1))}>{t('আগের মাস', 'Earlier')}</Btn><b className="grow" style={{ textAlign: 'center' }}>{monthOf(month)}</b><Btn disabled={month >= now} onClick={() => setMonth(shiftMonth(month, 1))}>{t('পরের মাস', 'Later')}</Btn></div>
        <Loaded of={of}>{({ statement: x }) => <div className="khata"><div className="rule month"><span /><span>{t('আগের জের', 'Brought forward')}</span><span className="num">{taka(x.opening)}</span></div>
            {x.entries.map((e, i) => <div className="rule month" key={i}><span>{day(e.at)}</span><div>{entryName(e)}{e.items.map((it, k) => <div className="soft small" key={k}>{nameOf(it)} {qtyOf(it)}, {taka(it.total)}</div>)}{e.total !== null && e.total !== e.amount && <div className="small">{t(`বিল ${taka(e.total)}, তখনই দিয়েছেন ${taka(e.total - e.amount)}`, `Bill ${taka(e.total)}, paid then ${taka(e.total - e.amount)}`)}</div>}</div><span className={`num ${e.amount < 0 ? 'paid' : ''}`}>{taka(e.amount)}</span></div>)}
            <div className="rule month"><span /><b>{t('বাকি', 'Due')}</b><span className="num red">{taka(x.closing)}</span></div></div>}</Loaded>
        {!link && <p className="soft small">{t('কাস্টমারের লিংক চালু থাকলে মেসেজে মালের তালিকার লিংকও যাবে।', 'With the link for the customer on, the message also has the address of the full list.')}</p>}
    </Box>;
}

function LinkBox({ customer: c, link, onLink, onClose }: { customer: Customer; link: string | null; onLink: (l: string | null) => void; onClose: () => void }) {
    const share = useApp((s) => s.me!.share);
    const [busy, run] = useBusy();
    const put = (on: boolean) => run(async () => onLink((await api<{ link: string | null }>('POST', `customers/${c.id}/link`, { on })).link));
    const send = () => { void api('POST', 'shared', { kind: 'link' }).catch(() => {}); window.open(waLink(linkText(get().me!.shop.name, c.name, link!), c.phone), '_blank', 'noopener'); };
    return <Box title={t('কাস্টমারের লিংক', 'Link for the customer')} onClose={onClose} foot={link ? <><Btn look="bad" busy={busy} onClick={() => put(false)}>{t('লিংক বন্ধ করুন', 'End the link')}</Btn>{share && <Btn look="main" onClick={send}><WhatsappLogo size={22} />{t('পাঠান', 'Send')}</Btn>}</> : <Btn look="main" big busy={busy} onClick={() => put(true)}>{t('লিংক বানান', 'Make a link')}</Btn>}>
        <p>{t(`এই লিংকে ${c.name} নিজের বাকি আর কেনা মালের তালিকা দেখতে পারবেন, কিছু বদলাতে পারবেন না। যার কাছে লিংক আছে সে-ই দেখতে পাবে।`, `${c.name} can see their own due and what they took, and change nothing. Anybody who has the link can see it.`)}</p>
        {link && <><div className="row"><Text readOnly value={link} onValue={() => {}} aria-label={t('লিংক', 'Link')} onFocus={(e) => e.target.select()} /><Btn onClick={() => void navigator.clipboard.writeText(link).then(() => say(t('কপি হয়েছে।', 'Copied.')))}>{t('কপি', 'Copy')}</Btn></div><p className="soft small">{t('বন্ধ করলে এই ঠিকানা আর কখনো খুলবে না। পরে নতুন লিংক বানানো যাবে।', 'Once ended, this address never opens again. You can make a new one.')}</p></>}
    </Box>;
}

/** What a regular customer takes every month. One press puts it all into a bill at today's prices. */
function ListBox({ customer: c, list, onClose, onDone }: { customer: Customer; list: StandingList | null; onClose: () => void; onDone: (l: StandingList[]) => void }) {
    const products = useApp((s) => s.products);
    const cart = useApp((s) => s.cart);
    const [name, setName] = useState(list?.name ?? t('মাসের বাজার', 'Monthly shopping'));
    const [items, setItems] = useState<ListItem[]>(list?.items ?? []);
    const [product, setProduct] = useState<Product | null>(null);
    const [qty, setQty] = useState<number | null>(null);
    const [busy, run] = useBusy();
    const main = (p: Product) => p.units.find((u) => u.is_default) ?? p.units[0];
    const add = () => { if (product && qty) { setItems([...items.filter((i) => i.product_id !== product.id), { product_id: product.id, unit_id: main(product).id, qty }]); setProduct(null); setQty(null); } };
    const of = (i: ListItem) => { const p = products.find((x) => x.id === i.product_id); const u = p?.units.find((x) => x.id === i.unit_id); return p && u ? { p, u, sum: Math.round((i.qty * (priceFor(u, c.tier) ?? 0)) / u.factor) } : null; };
    const total = items.reduce((a, i) => a + (of(i)?.sum ?? 0), 0);
    return <Box wide title={t(`${c.name}, মাসিক ফর্দ`, `${c.name}, monthly list`)} onClose={onClose} foot={<>{list && <Btn look="bad" busy={busy} onClick={() => run(async () => onDone((await api<{ lists: StandingList[] }>('DELETE', `customers/${c.id}/lists/${list.id}`)).lists))}>{t('ফর্দ মুছুন', 'Delete')}</Btn>}<Btn look="main" busy={busy} disabled={!items.length || !name.trim()} onClick={() => run(async () => onDone((await api<{ lists: StandingList[] }>('POST', `customers/${c.id}/lists`, { id: list?.id, name: name.trim(), items })).lists))}>{t('ফর্দ রাখুন', 'Save the list')}</Btn></>}>
        <Field label={t('নাম', 'Name')}><Text value={name} onValue={setName} maxLength={80} /></Field>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); add(); }}><PickProduct label={t('মাল যোগ করুন', 'Add an item')} value={product} onValue={(p) => { setProduct(p); setQty(null); }} />{product && <div className="row"><div className="grow"><QtyBox autoFocus base={product.base} value={qty} onValue={setQty} aria-label={t('কত', 'How much')} /></div><Btn look="main" disabled={!qty} onClick={add}><Plus size={20} />{t('ফর্দে লিখুন', 'Add')}</Btn></div>}</form>
        {!items.length && cart.lines.length > 0 && <Btn onClick={() => setItems(cart.lines.map((l) => ({ product_id: l.product_id, unit_id: l.unit_id, qty: l.qty })))}>{t(`এখনকার বিলের ${digits(cart.lines.length)}টি মাল নিন`, `Take the ${cart.lines.length} items of the open bill`)}</Btn>}
        {items.length > 0 && <table className="list"><tbody>{items.map((i) => { const x = of(i); return x && <tr key={i.product_id}><td><b>{nameOf(x.p)}</b></td><td className="num">{qtyOf({ qty: i.qty, base: x.p.base, factor: x.u.factor, unit_bn: x.u.name_bn, unit_en: x.u.name_en })}</td><td className="num">{taka(x.sum)}</td><td style={{ width: 48 }}><button type="button" className="icon" aria-label={t('বাদ দিন', 'Remove')} onClick={() => setItems(items.filter((k) => k !== i))}><Trash size={18} /></button></td></tr>; })}</tbody><tfoot><tr><td colSpan={2}>{t('আজকের দামে', 'At today’s prices')}</td><td className="num">{taka(total)}</td><td /></tr></tfoot></table>}
    </Box>;
}
