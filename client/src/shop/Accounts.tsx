import { ArrowRight, Bank, Plus } from '@phosphor-icons/react';
import { useState } from 'react';
import { dateOf, daysSince, digits, taka, todayYmd, when } from '../domain/format';
import { t } from '../lib/i18n';
import { api, useApp } from '../lib/store';
import { sync } from '../lib/sync';
import { Box, Btn, DateBox, Empty, Field, Loaded, Money, Pick, say, Text, useBusy, useLoad } from '../ui/kit';
import { type DrawerData, Entry, type Line, typeName } from './Cash';
import { PAY, payName, type PayMethod, type Supplier } from './Supply';

const BESIDE = PAY.filter((m) => m !== 'cash');

/** Mobile accounts, card and bank. The shop's own books of them: nothing is read from the operator. */
export function Accounts() {
    const of = useLoad(() => api<DrawerData>('GET', 'cash'), []);
    const [open, setOpen] = useState<'' | 'move' | 'expense' | PayMethod>('');
    return <Loaded of={of}>{(d) => <>
        <div className="panel"><table className="list"><tbody>{BESIDE.map((m) => <tr key={m} className="tap" onClick={() => setOpen(m)}><td><b>{payName(m)}</b></td><td className={`num money ${d.accounts![m] < 0 ? 'red' : ''}`} style={{ fontSize: 21 }}>{taka(d.accounts![m])}</td></tr>)}</tbody></table></div>
        <p className="soft small">{t('এই হিসাব আপনার লেখা বিক্রি, আদায় ও খরচ থেকে। আসল ব্যালেন্সের সাথে না মিললে লাইনটি চেপে ঠিক করুন।', 'Counted from what is written here. If the real balance differs, press the line and correct it.')}</p>
        <div className="row wrap twin"><Btn look="go" big onClick={() => setOpen('move')}>{t('টাকা সরান', 'Move money')}</Btn><Btn big onClick={() => setOpen('expense')}>{t('এখান থেকে খরচ', 'Expense from these')}</Btn></div>
        {open === 'move' && <MoveMoney onClose={() => setOpen('')} onDone={(x) => { of.setData(x); setOpen(''); }} />}
        {open === 'expense' && <Entry type="expense" accounts={BESIDE} onClose={() => setOpen('')} onDone={(x) => { of.setData(x); setOpen(''); }} />}
        {open !== '' && open !== 'move' && open !== 'expense' && <One account={open} balance={d.accounts![open]} onClose={() => setOpen('')} onDone={(x) => { of.setData(x); setOpen(''); }} />}</>}</Loaded>;
}

function MoveMoney({ onClose, onDone }: { onClose: () => void; onDone: (d: DrawerData) => void }) {
    const [from, setFrom] = useState<PayMethod>('bkash');
    const [to, setTo] = useState<PayMethod>('cash');
    const [amount, setAmount] = useState<number | null>(null);
    const [fee, setFee] = useState<number | null>(null);
    const [uuid] = useState(() => crypto.randomUUID());
    const [busy, run] = useBusy();
    const box = (value: PayMethod, put: (m: PayMethod) => void, label: string) => <Field label={label}><select className="input" value={value} onChange={(e) => put(e.target.value as PayMethod)}>{PAY.map((m) => <option key={m} value={m}>{payName(m)}</option>)}</select></Field>;
    return <Box title={t('টাকা সরান', 'Move money')} onClose={onClose} foot={<Btn look="main" big busy={busy} disabled={!amount || from === to} onClick={() => run(async () => { onDone(await api('POST', 'cash/transfer', { uuid, from, to, amount, fee: fee ?? 0 })); say(t('লেখা হয়েছে।', 'Written.')); })}>{t('সরালাম', 'Moved')} {amount ? taka(amount) : ''}</Btn>}>
        <div className="fromto">{box(from, setFrom, t('কোথা থেকে', 'From'))}<ArrowRight size={22} />{box(to, setTo, t('কোথায়', 'To'))}</div>
        {from === to && <p className="red">{t('দুই জায়গা আলাদা হতে হবে।', 'Choose two different places.')}</p>}
        <Field label={t('কত টাকা', 'How much')}><Money autoFocus className="huge" value={amount} onValue={setAmount} /></Field>
        <Field label={t('চার্জ কত কাটল', 'Charge')} hint={t('ক্যাশ আউট বা পাঠানোর চার্জ। খরচ হিসেবে ধরা হবে।', 'For cash out or sending. Counted as an expense.')}><Money value={fee} onValue={setFee} /></Field></Box>;
}

function One({ account, balance, onClose, onDone }: { account: PayMethod; balance: number; onClose: () => void; onDone: (d: DrawerData) => void }) {
    const of = useLoad(() => api<{ entries: Line[] }>('GET', `cash/accounts/${account}`), [account]);
    const [real, setReal] = useState<number | null>(null);
    const [uuid] = useState(() => crypto.randomUUID());
    const [busy, run] = useBusy();
    return <Box title={payName(account)} onClose={onClose}>
        <div className="sum-big"><span>{t('খাতায় আছে', 'In the books')}</span><b>{taka(balance)}</b></div>
        <div className="row" style={{ alignItems: 'end' }}><div className="grow"><Field label={t('অ্যাপে বা ব্যাংকে আসলে কত আছে', 'The real balance')}><Money value={real} onValue={setReal} /></Field></div><Btn busy={busy} disabled={real === null || real === balance} onClick={() => run(async () => onDone(await api('POST', 'cash/adjust', { uuid, account, balance: real })))}>{t('মিলিয়ে নিন', 'Correct')}</Btn></div>
        <Loaded of={of}>{(d) => (d.entries.length ? <table className="list"><tbody>{d.entries.map((e) => <tr key={e.id}><td>{e.type === 'sale' ? t('বিক্রি', 'Sale') : typeName(e.type)}{[e.category, e.note].filter(Boolean).map((x) => ` · ${x}`)}<div className="soft small">{when(e.at)}</div></td><td className="num money">{taka(e.amount)}</td></tr>)}</tbody></table> : <p className="soft">{t('এখনো কোনো লেনদেন নেই।', 'Nothing yet.')}</p>)}</Loaded></Box>;
}

// ------------------------------------------------------------------ cheques

interface Cheque { id: number; in: boolean; party: string | null; bank: string; number: string; amount: number; due_on: string; status: 'waiting' | 'cleared' | 'bounced' | 'cancelled'; note: string | null }
interface List { cheques: Cheque[] }
const stateName = (s: Cheque['status']) => ({ waiting: t('জমার অপেক্ষায়', 'Waiting'), cleared: t('পাস হয়েছে', 'Cleared'), bounced: t('বাউন্স', 'Bounced'), cancelled: t('বাতিল', 'Cancelled') })[s];

export function Cheques() {
    const of = useLoad(() => api<List>('GET', 'cheques'), []);
    const [open, setOpen] = useState<Cheque | 'new' | null>(null);
    const [busy, run] = useBusy();
    const today = todayYmd();
    const settle = (c: Cheque, status: Cheque['status']) => run(async () => { of.setData(await api('POST', `cheques/${c.id}`, { status })); setOpen(null); void sync(); });
    const row = (c: Cheque) => <tr key={c.id} className={c.status === 'waiting' ? 'tap' : ''} onClick={() => { if (c.status === 'waiting') setOpen(c); }}><td><b>{c.party}</b> <span className="soft small">{c.in ? t('থেকে পাওয়া', 'received') : t('কে দেওয়া', 'given')}</span><div className="soft small">{c.bank} {c.number}</div></td><td>{c.status === 'waiting' ? <span className={c.due_on < today ? 'red' : c.due_on === today ? '' : 'soft'}>{c.due_on === today ? t('আজ', 'Today') : dateOf(c.due_on)}{c.due_on < today && <div className="small">{t(`${digits(daysSince(c.due_on))} দিন পার`, `${daysSince(c.due_on)} days ago`)}</div>}</span> : <span className={`tag ${c.status === 'cleared' ? '' : 'bad'}`}>{stateName(c.status)}</span>}</td><td className="num money">{c.in ? '' : '−'}{taka(c.amount)}</td></tr>;
    return <Loaded of={of}>{(d) => { const wait = d.cheques.filter((c) => c.status === 'waiting'); const done = d.cheques.filter((c) => c.status !== 'waiting'); return <>
        <p className="soft">{t('চেক পাস হওয়ার আগে বাকি বা দেনা কমে না। পাস হলে এখানে লিখুন, টাকা ব্যাংকে উঠবে।', 'A due or debt stays until the cheque clears. Write it here then, and the money goes to the bank account.')}</p>
        <Btn look="go" big onClick={() => setOpen('new')}><Plus size={22} />{t('চেক লিখে রাখুন', 'Write a cheque down')}</Btn>
        {wait.length > 0 ? <section className="panel"><header><h2>{t('সামনে যেগুলো', 'Coming up')}</h2></header><table className="list"><tbody>{wait.map(row)}</tbody></table></section> : <Empty icon={<Bank size={40} />} title={t('কোনো চেক অপেক্ষায় নেই', 'No cheque is waiting')} />}
        {done.length > 0 && <section className="panel"><header><h2>{t('আগের চেক', 'Earlier')}</h2></header><table className="list"><tbody>{done.map(row)}</tbody></table></section>}
        {open === 'new' && <NewCheque onClose={() => setOpen(null)} onDone={(x) => { of.setData(x); setOpen(null); }} />}
        {open && open !== 'new' && <Box title={`${open.bank} ${open.number}`} onClose={() => setOpen(null)} foot={<><Btn look="bad" busy={busy} onClick={() => settle(open, 'bounced')}>{t('বাউন্স হয়েছে', 'Bounced')}</Btn><Btn look="main" busy={busy} onClick={() => settle(open, 'cleared')}>{t('পাস হয়েছে', 'Cleared')}</Btn></>}><div className="sum-big"><span>{open.party}</span><b>{taka(open.amount)}</b></div><p className="soft">{dateOf(open.due_on)}{open.note && ` · ${open.note}`}</p><Btn look="bare" busy={busy} onClick={() => settle(open, 'cancelled')}>{t('চেক ফেরত বা বাতিল', 'Handed back or cancelled')}</Btn></Box>}</>; }}</Loaded>;
}

function NewCheque({ onClose, onDone }: { onClose: () => void; onDone: (l: List) => void }) {
    const customers = useApp((s) => s.customers);
    const people = useLoad(() => api<{ suppliers: Supplier[] }>('GET', 'suppliers'), []);
    const [v, set] = useState({ side: 'customer' as 'customer' | 'supplier', who: '', bank: '', number: '', amount: null as number | null, due_on: '', note: '' });
    const [uuid] = useState(() => crypto.randomUUID());
    const [busy, run] = useBusy();
    const list = v.side === 'customer' ? customers : people.data?.suppliers ?? [];
    const id = list.find((c) => c.name === v.who.trim())?.id;
    return <Box title={t('চেক', 'Cheque')} onClose={onClose} foot={<Btn look="main" big busy={busy} disabled={!id || !v.bank.trim() || !v.number.trim() || !v.amount || !v.due_on} onClick={() => run(async () => onDone(await api('POST', 'cheques', { uuid, [`${v.side}_id`]: id, bank: v.bank.trim(), number: v.number.trim(), amount: v.amount, due_on: v.due_on, note: v.note || null })))}>{t('লিখে রাখুন', 'Write it down')}</Btn>}>
        <Pick value={v.side} onValue={(side) => set({ ...v, side, who: '' })} options={[['customer', t('কাস্টমার দিলেন', 'From a customer')], ['supplier', t('সাপ্লায়ারকে দিলাম', 'To a supplier')]]} />
        <Field label={v.side === 'customer' ? t('কাস্টমার', 'Customer') : t('সাপ্লায়ার', 'Supplier')} hint={v.who.trim() && !id ? t('এই নামে কেউ নেই। তালিকা থেকে বাছুন।', 'Nobody by this name. Choose from the list.') : undefined}><Text list="drawers" value={v.who} onValue={(who) => set({ ...v, who })} /><datalist id="drawers">{list.map((c) => <option key={c.id} value={c.name} />)}</datalist></Field>
        <div className="grid2"><Field label={t('ব্যাংক', 'Bank')}><Text value={v.bank} onValue={(bank) => set({ ...v, bank })} maxLength={80} /></Field><Field label={t('চেক নম্বর', 'Number')}><Text inputMode="numeric" value={v.number} onValue={(number) => set({ ...v, number })} maxLength={40} /></Field>
            <Field label={t('টাকা', 'Amount')}><Money aria-label={t('টাকা', 'Amount')} value={v.amount} onValue={(amount) => set({ ...v, amount })} /></Field><Field label={t('চেকের তারিখ', 'Date on it')}><DateBox value={v.due_on} onValue={(due_on) => set({ ...v, due_on })} /></Field></div>
        <Field label={t('নোট', 'Note')}><Text value={v.note} onValue={(note) => set({ ...v, note })} maxLength={190} /></Field></Box>;
}
