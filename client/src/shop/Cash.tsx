import { useState } from 'react';
import { clock, digits, taka, when } from '../domain/format';
import { t } from '../lib/i18n';
import { api, can, useApp } from '../lib/store';
import { sync } from '../lib/sync';
import { Box, Btn, Field, Loaded, Money, NumberBox, Pick, say, Text, useBusy, useLoad } from '../ui/kit';
import { Accounts, Cheques } from './Accounts';
import { Tabs } from './parts';
import { payName, type PayMethod } from './Supply';

interface Session { id: number; opened_by: string | null; closed_by: string | null; note: string | null; sellers: { name: string; total: number }[]; opening: number; opened_at: string; closed_at: string | null; by_type: Record<string, number>; expected: number; counted: number | null; difference: number | null; late: number }
export interface DrawerData { session: (Session & { entries: Line[] }) | null; last_counted: number; accounts: Record<string, number> | null; closed: Session[] }
export interface Line { id: number; type: string; amount: number; category: string | null; note: string | null; at: string }
const NOTES = [1000, 500, 200, 100, 50, 20, 10, 5, 2, 1];

export const typeName = (k: string) => (({ sale: t('নগদ বিক্রি', 'Cash sales'), sale_void: t('বাতিল বিলের ফেরত', 'Cancelled bills'), refund: t('মাল ফেরতের টাকা', 'Returns'), due: t('বাকি আদায়', 'Dues received'), expense: t('খরচ', 'Expenses'), owner_out: t('মালিক নিয়েছেন', 'Taken by the owner'), owner_in: t('মালিক দিয়েছেন', 'Put in by the owner'), purchase: t('মালের দাম দেওয়া', 'Paid for goods'), claim: t('ফেরত মালের টাকা', 'For goods returned'), deposit: t('খালির জামানত', 'Deposits on empties'), transfer_in: t('অন্য অ্যাকাউন্ট থেকে এল', 'Moved in'), transfer_out: t('অন্য অ্যাকাউন্টে গেল', 'Moved out'), mfs_charge: t('চার্জ', 'Charge'), adjust: t('হিসাব মেলানো', 'Corrected'), cod: t('ডেলিভারির মালের টাকা', 'Paid on delivery'), delivery_charge: t('ডেলিভারি চার্জ', 'Delivery charges') }) as Record<string, string>)[k] ?? k;
export const gapText = (d: number) => (d === 0 ? t('হিসাব মিলেছে', 'Exactly right') : d < 0 ? t(`${taka(-d)} কম`, `${taka(-d)} short`) : t(`${taka(d)} বেশি`, `${taka(d)} over`));

export function Cash({ tab }: { tab?: string }) {
    if (!can('approve')) return <div className="sheet-page slim"><h1>{t('ক্যাশ', 'Cash')}</h1><Drawer /></div>;
    const all: [string, string][] = [['', t('ড্রয়ার', 'Drawer')], ['accounts', t('বিকাশ ও ব্যাংক', 'Accounts')], ['cheques', t('চেক', 'Cheques')]];
    const here = all.some(([k]) => k === tab) ? tab! : '';
    return <div className="sheet-page slim"><h1>{t('ক্যাশ', 'Cash')}</h1><Tabs at="cash" here={here} all={all} />{here === 'accounts' ? <Accounts /> : here === 'cheques' ? <Cheques /> : <Drawer />}</div>;
}

function Drawer() {
    const synced = useApp((s) => s.syncedAt);
    const waiting = useApp((s) => s.sales.filter((x) => x.status === 'waiting').length);
    const of = useLoad(() => api<DrawerData>('GET', 'cash'), [], synced);
    const [open, setOpen] = useState<'' | 'expense' | 'owner_out' | 'owner_in' | 'close'>('');
    const [done, setDone] = useState<Session | null>(null);
    return <>
        {done && <div className="panel pad stack"><p className="soft">{t('ক্যাশ বন্ধ হয়েছে', 'The drawer is closed')}, {clock(done.closed_at!)}</p><div className="settle"><div><span>{t('থাকার কথা', 'Should be')}</span><b>{taka(done.expected)}</b></div><div><span>{t('গুনে পেলেন', 'Counted')}</span><b>{taka(done.counted!)}</b></div><div className="end"><span>{t('ফল', 'Result')}</span><b className={done.difference! < 0 ? 'red' : ''}>{gapText(done.difference!)}</b></div></div>{done.sellers.length > 1 && <p className="soft small">{t('কার বিক্রি কত নগদ:', 'Cash sales by person:')} {done.sellers.map((s) => `${s.name} ${taka(s.total)}`).join(', ')}</p>}</div>}
        <Loaded of={of}>{(d) => <>
            {d.session ? <>
                <div className="panel pad"><div className="settle"><div><span>{t('শুরুতে ছিল', 'At the start')}<div className="soft small">{when(d.session.opened_at)}{d.session.opened_by && `, ${d.session.opened_by}`}</div></span><b>{taka(d.session.opening)}</b></div>
                    {Object.entries(d.session.by_type).map(([k, v]) => <div key={k}><span>{typeName(k)}</span><b>{v > 0 ? '+ ' : ''}{taka(v).replace('−', '− ')}</b></div>)}
                    <div className="end"><span>{t('এখন থাকার কথা', 'Should be there now')}</span><b>{taka(d.session.expected)}</b></div></div>
                    {waiting > 0 && <p className="note">{t(`এই ডিভাইসের ${digits(waiting)}টি বিল এখনো জমা হয়নি, এখানে ধরা নেই।`, `${waiting} bills of this device are not sent yet and not counted here.`)}</p>}</div>
                <div className="row wrap"><Btn onClick={() => setOpen('expense')}>{t('খরচ লিখুন', 'Write an expense')}</Btn>{can('reports') && <><Btn onClick={() => setOpen('owner_out')}>{t('মালিক নিলেন', 'Owner takes')}</Btn><Btn onClick={() => setOpen('owner_in')}>{t('মালিক দিলেন', 'Owner puts in')}</Btn></>}<Btn look="go" className="push" big onClick={() => { void sync(); setOpen('close'); }}>{t('ক্যাশ গুনে বন্ধ করুন', 'Count and close')}</Btn></div>
                {d.session.entries.some((e) => e.note || ['expense', 'owner_out', 'owner_in'].includes(e.type)) && <section className="panel"><header><h2>{t('হাতে লেখা হিসাব', 'Written by hand')}</h2></header><table className="list"><tbody>{d.session.entries.filter((e) => e.note || ['expense', 'owner_out', 'owner_in'].includes(e.type)).map((e) => <tr key={e.id}><td>{typeName(e.type)}{[e.category, e.note].filter(Boolean).map((x) => ` · ${x}`)}<div className="soft small">{clock(e.at)}</div></td><td className="num money">{taka(e.amount)}</td></tr>)}</tbody></table></section>}
            </> : <Start last={d.last_counted} onDone={(x) => { of.setData(x); setDone(null); }} />}
            {d.closed.length > 0 && <section className="panel"><header><h2>{t('আগের ক্লোজিং', 'Earlier closings')}</h2></header><table className="list"><thead><tr><th>{t('কখন', 'When')}</th><th className="num">{t('থাকার কথা', 'Should be')}</th><th className="num">{t('গোনা', 'Counted')}</th><th className="num">{t('ফল', 'Result')}</th></tr></thead><tbody>{d.closed.map((s) => <tr key={s.id}><td>{when(s.closed_at!)}{s.closed_by && <div className="small soft">{s.closed_by}{s.note && ` · ${s.note}`}</div>}{s.late !== 0 && <div className="small soft">{t(`${taka(s.late)} পরে এসেছে`, `${taka(s.late)} arrived later`)}</div>}</td><td className="num">{taka(s.expected)}</td><td className="num">{taka(s.counted!)}</td><td className={`num ${s.difference! < 0 ? 'red' : ''}`}><b>{gapText(s.difference!)}</b></td></tr>)}</tbody></table></section>}
            {open === 'close' && <Close onClose={() => setOpen('')} onDone={(s) => { setDone(s); setOpen(''); of.again(); }} />}
            {(open === 'expense' || open === 'owner_out' || open === 'owner_in') && <Entry type={open} onClose={() => setOpen('')} onDone={(x) => { of.setData(x); setOpen(''); }} />}
        </>}</Loaded></>;
}

function Start({ last, onDone }: { last: number; onDone: (d: DrawerData) => void }) {
    const [amount, setAmount] = useState<number | null>(last);
    const [busy, run] = useBusy();
    return <form className="panel pad stack" onSubmit={(e) => { e.preventDefault(); void run(async () => onDone(await api('POST', 'cash/open', { opening: amount ?? 0 }))); }}><h2>{t('দিন শুরু: ড্রয়ারে এখন কত টাকা?', 'Start of the day: how much is in the drawer?')}</h2>
        <Money className="huge" value={amount} onValue={setAmount} aria-label={t('টাকা', 'Amount')} />{last > 0 && <p className="soft small">{t(`শেষবার গুনে ${taka(last)} রেখেছিলেন।`, `${taka(last)} was there at the last count.`)}</p>}
        <Btn type="submit" look="main" big busy={busy}>{t('ক্যাশ খুলুন', 'Open the drawer')}</Btn></form>;
}

const SPENT = () => [t('চা-নাশতা', 'Tea & snacks'), t('ভ্যান ভাড়া', 'Van fare'), t('বিদ্যুৎ বিল', 'Electricity'), t('পলিথিন ও প্যাকেট', 'Bags'), t('দোকান ভাড়া', 'Rent'), t('MFS চার্জ', 'MFS charge'), t('মেরামত', 'Repairs')];

export function Entry({ type, accounts, onClose, onDone }: { type: 'expense' | 'owner_out' | 'owner_in'; accounts?: PayMethod[]; onClose: () => void; onDone: (d: DrawerData) => void }) {
    const [amount, setAmount] = useState<number | null>(null);
    const [category, setCategory] = useState('');
    const [note, setNote] = useState('');
    const [account, setAccount] = useState<PayMethod>(accounts?.[0] ?? 'cash');
    const [uuid] = useState(() => crypto.randomUUID());
    const [busy, run] = useBusy();
    const ready = !!amount && (type !== 'expense' || !!category || !!note.trim());
    const save = () => run(async () => { onDone(await api('POST', 'cash/entries', { uuid, type, account, amount, category: category || null, note: note || null })); say(t('লেখা হয়েছে।', 'Written.')); });
    const title = { expense: t('কিসে খরচ হলো?', 'What was it spent on?'), owner_out: t('মালিক কত নিলেন?', 'How much did the owner take?'), owner_in: t('মালিক কত দিলেন?', 'How much did the owner put in?') }[type];
    return <Box title={title} onClose={onClose} foot={<Btn look="main" big busy={busy} disabled={!ready} onClick={save}>{t('লিখে রাখুন', 'Write it down')}</Btn>}>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); if (ready) void save(); }}><Money autoFocus className="huge" value={amount} onValue={setAmount} aria-label={t('টাকা', 'Amount')} />
            {accounts && <Pick value={account} onValue={setAccount} options={accounts.map((m) => [m, payName(m)])} />}
            {type === 'expense' && <div className="chips">{SPENT().map((x) => <button type="button" key={x} aria-pressed={category === x} onClick={() => setCategory(category === x ? '' : x)}>{x}</button>)}</div>}
            <Field label={type === 'expense' ? t('অন্য কিছু হলে লিখুন', 'Something else') : t('নোট', 'Note')}><Text value={note} onValue={setNote} maxLength={190} /></Field><button hidden /></form>
    </Box>;
}

/** The expected amount is not shown here, so that the drawer is really counted. */
function Close({ onClose, onDone }: { onClose: () => void; onDone: (s: Session) => void }) {
    const waiting = useApp((s) => s.sales.filter((x) => x.status === 'waiting').length);
    const [n, setN] = useState<Record<number, number | null>>({});
    const [direct, setDirect] = useState<number | null>(null);
    const [note, setNote] = useState('');
    const [busy, run] = useBusy();
    const counted = NOTES.reduce((a, x) => a + (n[x] ?? 0) * x * 100, 0);
    const byNotes = Object.values(n).some((x) => x !== null);
    const total = byNotes ? counted : direct;
    return <Box wide title={t('ড্রয়ারের টাকা গুনুন', 'Count the drawer')} onClose={onClose} foot={<Btn look="main" big busy={busy} disabled={total === null} onClick={() => run(async () => onDone((await api<{ closed: Session }>('POST', 'cash/close', { counted: total, note: note || null, notes: byNotes ? Object.fromEntries(Object.entries(n).filter(([, v]) => v)) : null })).closed))}>{total === null ? t('ক্যাশ বন্ধ করুন', 'Close the drawer') : t(`${taka(total)} গুনে ক্যাশ বন্ধ করুন`, `Close with ${taka(total)}`)}</Btn>}>
        {waiting > 0 && <p className="note bad">{t(`এই ডিভাইসের ${digits(waiting)}টি বিল জমা হয়নি। আগে ইন্টারনেট চালু করলে হিসাব ঠিক আসবে।`, `${waiting} bills of this device are not sent. Connect first for a correct result.`)}</p>}
        <div className="notes">{NOTES.map((x) => <label key={x}><b className="num">{taka(x * 100)}</b><NumberBox places={0} value={n[x] ?? null} onValue={(v) => setN({ ...n, [x]: v })} placeholder={t('কয়টি', 'count')} aria-label={taka(x * 100)} /><span className="num soft">{n[x] ? taka(n[x]! * x * 100) : ''}</span></label>)}</div>
        <Field label={t('অথবা মোট টাকা সরাসরি লিখুন', 'Or write the total')}><Money className="huge" value={byNotes ? counted : direct} disabled={byNotes} onValue={setDirect} /></Field>
        <Field label={t('নোট', 'Note')}><Text value={note} onValue={setNote} maxLength={190} /></Field>
    </Box>;
}
