import { CalendarCheck, FileArrowUp, Plus, Trash, WhatsappLogo } from '@phosphor-icons/react';
import { useMemo, useState } from 'react';
import { dateOf, daysSince, digits, latin, taka, todayYmd } from '../domain/format';
import { type OldRow, oldBook } from '../domain/oldbook';
import { dueText, halkhataText, waLink } from '../domain/share';
import { t } from '../lib/i18n';
import { api, can, get, useApp } from '../lib/store';
import { sync } from '../lib/sync';
import type { Customer } from '../lib/types';
import { readSheet, readText } from '../lib/xlsx';
import { Box, Btn, DateBox, Empty, Field, go, Loaded, Money, NumberBox, Pick, say, Text, useBusy, useLoad } from '../ui/kit';
import { Receive } from './Due';

export const phoneOf = (p: string | null) => (p ? digits(p.replace(/^880/, '0')) : '');

/** Opens the shopkeeper's own WhatsApp and remembers that this customer was reminded today. */
export function remind(c: { uuid: string; name: string; phone: string | null }, due: number, link?: string | null) {
    void api('POST', 'shared', { kind: 'due', customer: c.uuid }).then(() => sync()).catch(() => {});
    window.open(waLink(dueText(get().me!.shop.name, c.name, due, link), c.phone), '_blank', 'noopener');
}

// ------------------------------------------------------------------ who to remind today

export function Remind() {
    const customers = useApp((s) => s.customers);
    const share = useApp((s) => s.me!.share);
    const [pay, setPay] = useState<Customer | null>(null);
    const today = todayYmd();
    const rows = customers.filter((c) => c.due > 0 && c.due_date && c.due_date <= today).sort((a, b) => a.due_date!.localeCompare(b.due_date!) || b.due - a.due);
    const done = (c: Customer) => c.reminded_at !== null && daysSince(c.reminded_at) < 1;
    if (!rows.length) return <Empty icon={<CalendarCheck size={42} />} title={t('আজ কাউকে তাগাদা দেওয়ার নেই', 'Nobody to remind today')}><p>{t('টাকা নেওয়ার সময় “বাকিটা কবে দেবেন” লিখে রাখলে সেই দিন নাম এখানে উঠবে।', 'Write when the rest will come, and the name appears here on that day.')}</p></Empty>;
    return <><div className="sum-big"><span>{t(`${digits(rows.length)} জনের দেওয়ার কথা`, `${rows.length} promised to pay`)}</span><b className="red">{taka(rows.reduce((a, c) => a + c.due, 0))}</b></div>
        <div className="panel">{rows.map((c) => <div className="dun" key={c.uuid}><a className="grow" href={`#/due/${c.uuid}`}><b>{c.name}</b><span className="soft small">{c.due_date === today ? t('আজ দেওয়ার কথা', 'Promised today') : t(`কথা ছিল ${dateOf(c.due_date!)}`, `Promised ${dateOf(c.due_date!)}`)}{done(c) && ` · ${t('আজ তাগাদা দিয়েছেন', 'reminded today')}`}</span></a><b className="amount red">{taka(c.due)}</b>
            <div className="acts">{share && <Btn onClick={() => remind(c, c.due)}><WhatsappLogo size={22} />{done(c) ? t('আবার তাগাদা', 'Again') : t('তাগাদা দিন', 'Remind')}</Btn>}<Btn look="go" onClick={() => setPay(c)}>{t('টাকা পেলাম', 'Received')}</Btn></div></div>)}</div>
        {pay && <Receive customer={pay} due={pay.due} onClose={() => setPay(null)} />}</>;
}

// ------------------------------------------------------------------ how old

interface AgeRow { id: number; due: number; ages: number[]; oldest: string }
export function Ages() {
    const customers = useApp((s) => s.customers);
    const of = useLoad(() => api<{ customers: AgeRow[] }>('GET', 'customers/ages'), []);
    const [slot, setSlot] = useState(-1);
    const heads = [t('৭ দিন', '7 days'), t('৮–১৫', '8–15'), t('১৬–৩০', '16–30'), t('৩০+', '30+')];
    return <Loaded of={of}>{(d) => {
        const sum = heads.map((_, i) => d.customers.reduce((a, r) => a + r.ages[i], 0));
        const rows = d.customers.filter((r) => slot < 0 || r.ages[slot] > 0).sort((a, b) => b.ages[3] - a.ages[3] || b.due - a.due);
        if (!d.customers.length) return <Empty title={t('কারো কাছে বাকি নেই', 'Nobody owes anything')} />;
        return <><p className="soft">{t('কতদিন আগের মাল এখনো বাকি। টাকা দিলে সবচেয়ে পুরোনো বাকি আগে কাটে।', 'How long ago the unpaid goods were taken. A payment clears the oldest first.')}</p>
            <div className="ages">{heads.map((h, i) => <button type="button" key={h} aria-pressed={slot === i} onClick={() => setSlot(slot === i ? -1 : i)}><span>{h}</span><b className={i === 3 && sum[i] ? 'red' : ''}>{taka(sum[i])}</b></button>)}</div>
            <div className="panel scroll"><table className="list"><thead><tr><th>{t('কাস্টমার', 'Customer')}</th>{heads.map((h) => <th key={h} className="num no-phone">{h}</th>)}<th className="num">{t('মোট', 'Total')}</th></tr></thead><tbody>{rows.map((r) => { const c = customers.find((x) => x.id === r.id); return c && <tr key={r.id} className="tap" onClick={() => go(`due/${c.uuid}`)}><td><b>{c.name}</b><div className="soft small">{t(`সবচেয়ে পুরোনো ${digits(daysSince(r.oldest))} দিন`, `Oldest ${daysSince(r.oldest)} days`)}</div></td>{r.ages.map((a, i) => <td key={i} className={`num no-phone ${i === 3 && a ? 'red' : ''}`}>{a ? taka(a) : ''}</td>)}<td className="num money">{taka(slot < 0 ? r.due : r.ages[slot])}</td></tr>; })}</tbody></table></div></>;
    }}</Loaded>;
}

// ------------------------------------------------------------------ halkhata

interface Event { id: number; title: string; held_on: string; people: number; due_then: number; collected: number }
interface Guest { customer_id: number; uuid: string; name: string; phone: string | null; due_then: number; due: number; paid: number; invited: boolean }

export function Halkhata({ id }: { id?: string }) {
    if (id) return <OneHalkhata id={Number(id)} />;
    return <Halkhatas />;
}

function Halkhatas() {
    const of = useLoad(() => api<{ halkhatas: Event[] }>('GET', 'halkhatas'), []);
    const [adding, setAdding] = useState(false);
    return <Loaded of={of}>{(d) => <>
        {d.halkhatas.length ? <div className="panel"><table className="list"><tbody>{d.halkhatas.map((h) => <tr key={h.id} className="tap" onClick={() => go(`due/halkhata/${h.id}`)}><td><b>{h.title}</b><div className="soft small">{dateOf(h.held_on)}, {t(`${digits(h.people)} জন`, `${h.people} people`)}</div></td><td className="num"><span className="money">{taka(h.collected)}</span><div className="soft small">{t(`${taka(h.due_then)} এর মধ্যে`, `of ${taka(h.due_then)}`)}</div></td></tr>)}</tbody></table></div>
            : <Empty title={t('এখনো কোনো হালখাতা খোলা হয়নি', 'No halkhata yet')}><p>{t('হালখাতা খুললে যাদের বাকি আছে সবার নাম উঠবে। সেখান থেকে দাওয়াত দিন আর সেদিনের আদায় দেখুন।', 'Everybody who owes is listed. Invite them from there and see what comes in.')}</p></Empty>}
        {can('approve') && <Btn look="go" big onClick={() => setAdding(true)}><Plus size={22} />{t('হালখাতা খুলুন', 'Open a halkhata')}</Btn>}
        {adding && <NewHalkhata onClose={() => setAdding(false)} />}</>}</Loaded>;
}

function NewHalkhata({ onClose }: { onClose: () => void }) {
    const [title, setTitle] = useState(t('শুভ হালখাতা', 'Halkhata'));
    const [day, setDay] = useState('');
    const [uuid] = useState(() => crypto.randomUUID());
    const [busy, run] = useBusy();
    return <Box title={t('হালখাতা খুলুন', 'Open a halkhata')} onClose={onClose} foot={<Btn look="main" big busy={busy} disabled={!title.trim() || !day} onClick={() => run(async () => { const r = await api<{ halkhata: Event }>('POST', 'halkhatas', { uuid, title: title.trim(), held_on: day }); go(`due/halkhata/${r.halkhata.id}`); })}>{t('তালিকা বানান', 'Make the list')}</Btn>}>
        <Field label={t('নাম', 'Name')}><Text autoFocus value={title} onValue={setTitle} maxLength={120} /></Field>
        <Field label={t('কবে', 'When')}><DateBox value={day} onValue={setDay} min={todayYmd()} /></Field></Box>;
}

function OneHalkhata({ id }: { id: number }) {
    const synced = useApp((s) => s.syncedAt);
    const customers = useApp((s) => s.customers);
    const share = useApp((s) => s.me!.share);
    const of = useLoad(() => api<{ halkhata: Event & { guests: Guest[] } }>('GET', `halkhatas/${id}`), [id], synced);
    const [pay, setPay] = useState<Guest | null>(null);
    const invite = (g: Guest, h: Event) => {
        void api('POST', 'shared', { kind: 'halkhata' }).catch(() => {});
        void api('POST', `halkhatas/${id}/invited/${g.customer_id}`).then(of.again).catch(() => {});
        window.open(waLink(halkhataText(get().me!.shop.name, g.name, h.title, h.held_on, g.due), g.phone), '_blank', 'noopener');
    };
    const who = pay && customers.find((c) => c.uuid === pay.uuid);
    return <Loaded of={of}>{({ halkhata: h }) => <><a href="#/due/halkhata">{t('← সব হালখাতা', '← All')}</a>
        <div className="head"><h2 className="grow" style={{ fontSize: 24 }}>{h.title}</h2><span className="soft">{dateOf(h.held_on)}</span></div>
        <div className="sum-big"><span>{t('আদায় হয়েছে', 'Collected')}</span><b>{taka(h.collected)}</b></div>
        <progress max={h.due_then || 1} value={h.collected} aria-label={t('আদায়', 'Collected')} /><p className="soft small">{t(`খাতা খোলার দিন মোট বাকি ছিল ${taka(h.due_then)}`, `${taka(h.due_then)} was owed when it was opened`)}</p>
        <div className="panel">{h.guests.map((g) => <div className="dun" key={g.customer_id}><a className="grow" href={`#/due/${g.uuid}`}><b>{g.name}</b><span className="soft small">{[phoneOf(g.phone), g.invited && t('দাওয়াত দেওয়া হয়েছে', 'invited'), g.paid > 0 && t(`দিলেন ${taka(g.paid)}`, `paid ${taka(g.paid)}`)].filter(Boolean).join(' · ')}</span></a><b className={`amount ${g.due > 0 ? 'red' : 'soft'}`}>{g.due > 0 ? taka(g.due) : t('শোধ', 'Paid')}</b>
            <div className="acts">{share && <Btn onClick={() => invite(g, h)}><WhatsappLogo size={22} />{t('দাওয়াত দিন', 'Invite')}</Btn>}{g.due > 0 && <Btn look="go" onClick={() => setPay(g)}>{t('টাকা পেলাম', 'Received')}</Btn>}</div></div>)}</div>
        {pay && who && <Receive customer={who} due={pay.due} halkhata={h.id} onClose={() => { setPay(null); of.again(); }} />}</>}</Loaded>;
}

// ------------------------------------------------------------------ empties

interface Kind { id: number; name: string; value: number; active: boolean }
interface Held { item_id: number; customer_id: number | null; supplier_id: number | null; name: string; qty: number; amount: number }
interface Deposits { items: Kind[]; held: Held[] }

export function Empties() {
    const of = useLoad(() => api<Deposits>('GET', 'deposits'), []);
    const [kind, setKind] = useState<Kind | 'new' | null>(null);
    const [move, setMove] = useState<{ held?: Held; back: boolean } | null>(null);
    return <Loaded of={of}>{(d) => {
        const name = (id: number) => d.items.find((i) => i.id === id)?.name ?? '';
        const part = (rows: Held[], title: string) => rows.length > 0 && <section className="panel"><header><h2 className="grow">{title}</h2></header><table className="list"><tbody>{rows.map((h, i) => <tr key={i}><td><b>{h.name}</b><div className="soft small">{name(h.item_id)}</div></td><td className="num"><b>{digits(h.qty)}</b> {t('টি', 'pc')}</td><td className="num">{taka(h.amount)}</td><td className="num"><Btn onClick={() => setMove({ held: h, back: true })}>{t('ফেরত', 'Returned')}</Btn></td></tr>)}</tbody></table></section>;
        if (!d.items.length) return <><Empty title={t('খালি বোতল, ক্রেট বা সিলিন্ডারের হিসাব', 'Bottles, crates and cylinders')}><p>{t('কে কয়টা খালি নিয়ে গেছে আর কত টাকা জমা রেখেছে, এখানে লেখা থাকবে।', 'Who has how many of them, and the deposit they left.')}</p></Empty>{can('approve') && <Btn look="go" big onClick={() => setKind('new')}><Plus size={22} />{t('প্রথমটি যোগ করুন', 'Add the first')}</Btn>}{kind && <KindBox kind={null} onClose={() => setKind(null)} onDone={(x) => { of.setData(x); setKind(null); }} />}</>;
        return <><Btn look="go" big onClick={() => setMove({ back: false })}>{t('কে নিয়ে গেল লিখুন', 'Write who took one')}</Btn>
            {part(d.held.filter((h) => h.customer_id), t('কাস্টমারের কাছে আছে', 'With customers'))}
            {can('purchase') && part(d.held.filter((h) => h.supplier_id), t('সাপ্লায়ারকে ফেরত দিতে হবে', 'To return to suppliers'))}
            {!d.held.length && <p className="soft">{t('এখন কারো কাছে কিছু নেই।', 'Nothing is out now.')}</p>}
            <section className="panel"><header><h2 className="grow">{t('জিনিস ও জামানত', 'Items and deposit')}</h2>{can('approve') && <Btn onClick={() => setKind('new')}><Plus size={18} />{t('নতুন', 'New')}</Btn>}</header><table className="list"><tbody>{d.items.map((i) => <tr key={i.id} className={can('approve') ? 'tap' : ''} onClick={() => can('approve') && setKind(i)}><td>{i.name}</td><td className="num money">{taka(i.value)}</td></tr>)}</tbody></table></section>
            {kind && <KindBox kind={kind === 'new' ? null : kind} onClose={() => setKind(null)} onDone={(x) => { of.setData(x); setKind(null); }} />}
            {move && <Move of={d} start={move} onClose={() => setMove(null)} onDone={(x) => { of.setData(x); setMove(null); }} />}</>;
    }}</Loaded>;
}

function KindBox({ kind, onClose, onDone }: { kind: Kind | null; onClose: () => void; onDone: (d: Deposits) => void }) {
    const [name, setName] = useState(kind?.name ?? '');
    const [value, setValue] = useState<number | null>(kind?.value ?? null);
    const [busy, run] = useBusy();
    return <Box title={t('কী জিনিস?', 'What is it?')} onClose={onClose} foot={<Btn look="main" big busy={busy} disabled={!name.trim() || value === null} onClick={() => run(async () => onDone(await api('POST', 'deposits/items', { id: kind?.id, name: name.trim(), value })))}>{t('রাখুন', 'Save')}</Btn>}>
        <Field label={t('নাম', 'Name')} hint={t('যেমন এলপিজি ১২ কেজি, কোকের ক্রেট', 'Such as LPG 12 kg, crate of cola')}><Text autoFocus value={name} onValue={setName} maxLength={80} /></Field>
        <Field label={t('একটির জামানত', 'Deposit for one')}><Money value={value} onValue={setValue} /></Field></Box>;
}

function Move({ of, start, onClose, onDone }: { of: Deposits; start: { held?: Held; back: boolean }; onClose: () => void; onDone: (d: Deposits) => void }) {
    const customers = useApp((s) => s.customers);
    const people = useLoad(() => (can('purchase') ? api<{ suppliers: { id: number; name: string }[] }>('GET', 'suppliers') : Promise.resolve({ suppliers: [] })), []);
    const { held, back } = start;
    const [side, setSide] = useState<'customer' | 'supplier'>(held?.supplier_id ? 'supplier' : 'customer');
    const [item, setItem] = useState(held?.item_id ?? of.items[0].id);
    const [who, setWho] = useState(held?.name ?? '');
    const [qty, setQty] = useState<number | null>(held?.qty ?? 1);
    const value = of.items.find((i) => i.id === item)!.value;
    const [money, setMoney] = useState<number | null | undefined>(undefined);
    const amount = money === undefined ? (held && qty === held.qty ? held.amount : (qty ?? 0) * value) : money ?? 0;
    const [uuid] = useState(() => crypto.randomUUID());
    const [busy, run] = useBusy();
    const list = side === 'customer' ? customers : people.data?.suppliers ?? [];
    const id = held ? held.customer_id ?? held.supplier_id : list.find((c) => c.name === who.trim())?.id;
    const sign = back ? -1 : 1;
    return <Box title={back ? t(`${held!.name} কয়টি ফেরত দিলেন?`, `How many did ${held!.name} return?`) : t('কে নিয়ে গেল?', 'Who took it?')} onClose={onClose} foot={<Btn look="main" big busy={busy} disabled={!id || !qty} onClick={() => run(async () => onDone(await api('POST', 'deposits', { uuid, item_id: item, [`${side}_id`]: id, qty: qty! * sign, amount: amount * sign })))}>{t('লিখে রাখুন', 'Write it down')}</Btn>}>
        {!held && <>{can('purchase') && <Pick value={side} onValue={(s) => { setSide(s); setWho(''); }} options={[['customer', t('কাস্টমার নিলেন', 'A customer took it')], ['supplier', t('সাপ্লায়ার দিলেন', 'A supplier left it')]]} />}
            {of.items.length > 1 && <Pick value={item} onValue={setItem} options={of.items.filter((i) => i.active).map((i) => [i.id, i.name])} />}
            <Field label={side === 'customer' ? t('কাস্টমার', 'Customer') : t('সাপ্লায়ার', 'Supplier')} hint={who.trim() && !id ? t('এই নামে কেউ নেই। তালিকা থেকে বাছুন।', 'Nobody by this name. Choose from the list.') : undefined}><Text list="holders" value={who} onValue={setWho} /><datalist id="holders">{list.map((c) => <option key={c.id} value={c.name} />)}</datalist></Field></>}
        <div className="grid2"><Field label={t('কয়টি', 'How many')}><NumberBox places={0} value={qty} onValue={setQty} /></Field>
            <Field label={back === (side === 'customer') ? t('জামানত ফেরত দিলেন', 'Deposit paid out') : t('জামানত নিলেন', 'Deposit taken')} hint={t('ক্যাশে উঠে যাবে', 'Goes into the cash book')}><Money value={amount} onValue={setMoney} /></Field></div></Box>;
}

// ------------------------------------------------------------------ the old paper book

const blank = (): OldRow & { uuid: string } => ({ uuid: crypto.randomUUID(), name: '', phone: '', address: '', due: null });

export function OldBook() {
    const customers = useApp((s) => s.customers);
    const [rows, setRows] = useState(() => Array.from({ length: 6 }, blank));
    const [busy, run] = useBusy();
    const known = useMemo(() => new Set(customers.flatMap((c) => [c.name.trim(), c.phone?.replace(/^880/, '0') ?? '']).filter(Boolean)), [customers]);
    const twice = (r: OldRow) => known.has(r.name.trim()) || (r.phone !== '' && known.has(latin(r.phone)));
    const good = rows.filter((r) => r.name.trim() && !twice(r));
    const put = (sheet: string[][]) => {
        const read = oldBook(sheet);
        if (!read.length) return say(t('এই ফাইলে নামের কোনো কলাম পাওয়া গেল না।', 'No column of names was found.'), true);
        setRows([...rows.filter((r) => r.name.trim()), ...read.map((r) => ({ ...r, uuid: crypto.randomUUID() }))].slice(0, 1000));
    };
    const edit = (uuid: string, change: Partial<OldRow>) => setRows((all) => { const next = all.map((r) => (r.uuid === uuid ? { ...r, ...change } : r)); return next.at(-1)!.name ? [...next, blank()] : next; });
    const save = () => run(async () => {
        const r = await api<{ added: number }>('POST', 'customers/import', { rows: good.map((x) => ({ uuid: x.uuid, name: x.name.trim(), phone: latin(x.phone) || null, address: x.address || null, opening_due: x.due ?? 0 })) }, 60);
        await sync();
        say(t(`${digits(r.added)} জনের বাকি খাতায় উঠেছে।`, `${r.added} people are in the book.`));
        go('due');
    });
    return <><p className="soft">{t('পুরোনো খাতা দেখে লিখুন, অথবা Excel থেকে কপি করে প্রথম ঘরে পেস্ট করুন। ফাইল দিলে নাম, মোবাইল ও বাকির কলাম নিজে থেকেই চিনে নেবে।', 'Type from the old book, or copy from Excel and paste into the first box. A file works too: the columns are found by themselves.')}</p>
        <label className="btn"><FileArrowUp size={20} />{t('Excel বা CSV ফাইল দিন', 'Choose an Excel or CSV file')}<input type="file" accept=".xlsx,.csv,.txt" className="hide" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void readSheet(f).then(put, () => say(t('ফাইলটি পড়া গেল না। Excel থেকে .xlsx বা .csv হিসেবে সেভ করে দিন।', 'The file could not be read. Save it as .xlsx or .csv.'), true)); }} /></label>
        <div className="panel oldbook"><div className="r h"><span>{t('নাম', 'Name')}</span><span>{t('মোবাইল', 'Mobile')}</span><span className="num">{t('বাকি', 'Due')}</span><span /></div>{rows.map((r, i) => <div className="r" key={r.uuid}>
            <Text aria-label={t('নাম', 'Name')} value={r.name} onValue={(name) => edit(r.uuid, { name })} maxLength={120} className={r.name && twice(r) ? 'wrong' : ''} onPaste={(e) => { const text = e.clipboardData.getData('text'); if (/[\t\n]/.test(text.trim())) { e.preventDefault(); put(readText(text)); } }} />
            <Text aria-label={t('মোবাইল', 'Mobile')} inputMode="tel" value={r.phone} onValue={(phone) => edit(r.uuid, { phone })} maxLength={20} /><Money aria-label={t('বাকি', 'Due')} value={r.due} onValue={(due) => edit(r.uuid, { due })} />
            <button type="button" className="icon" aria-label={t('বাদ দিন', 'Remove')} onClick={() => setRows(rows.length > 1 ? rows.filter((_, k) => k !== i) : [blank()])}><Trash size={18} /></button>{r.name && twice(r) && <small className="red">{t('আগেই খাতায় আছে, আবার উঠবে না', 'In the book already, will not be added')}</small>}</div>)}</div>
        <div className="savebar"><Btn look="main" big busy={busy} disabled={!good.length} onClick={save}>{good.length ? t(`${digits(good.length)} জন, মোট ${taka(good.reduce((a, r) => a + (r.due ?? 0), 0))} খাতায় তুলুন`, `Add ${good.length} people, ${taka(good.reduce((a, r) => a + (r.due ?? 0), 0))}`) : t('খাতায় তুলুন', 'Add to the book')}</Btn></div></>;
}
