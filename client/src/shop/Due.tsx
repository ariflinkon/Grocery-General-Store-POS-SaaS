import { BookOpenText, UserPlus } from '@phosphor-icons/react';
import { useMemo, useState } from 'react';
import { dateOf, digits, latin, taka, todayYmd } from '../domain/format';
import { t } from '../lib/i18n';
import { methodName } from '../lib/receipt';
import { api, can, useApp, usePending } from '../lib/store';
import { sync } from '../lib/sync';
import type { Customer, Method } from '../lib/types';
import { Box, Btn, Check, DateBox, Empty, Field, go, Money, Pick, say, Text, useBusy } from '../ui/kit';
import { Ages, Empties, Halkhata, OldBook, Remind } from './DueMore';
import { Page } from './DuePage';
import { Tabs } from './parts';

/** The book, and beside it the ways to get the money in. */
export function Due({ path }: { path: string[] }) {
    const customers = useApp((s) => s.customers);
    const [at = '', id] = path;
    const one = customers.find((c) => c.uuid === at);
    if (one) return <Page customer={one} />;
    const today = todayYmd();
    const calls = customers.filter((c) => c.due > 0 && c.due_date && c.due_date <= today).length;
    const all: [string, string][] = [['', t('খাতা', 'Book')], ['remind', t('আজ তাগাদা দিন', 'Remind today') + (calls ? ` (${digits(calls)})` : '')], ['ages', t('কতদিনের বাকি', 'How old')], ['halkhata', t('হালখাতা', 'Halkhata')], ['empties', t('খালি বোতল ও জামানত', 'Empties')]];
    const here = at === 'old' || all.some(([k]) => k === at) ? at : '';
    return <div className="sheet-page slim"><h1>{t('বাকির খাতা', 'Due book')}</h1><Tabs at="due" here={here} all={all} />
        {here === 'remind' ? <Remind /> : here === 'ages' ? <Ages /> : here === 'halkhata' ? <Halkhata id={id} /> : here === 'empties' ? <Empties /> : here === 'old' ? <OldBook /> : <Index />}</div>;
}

function Index() {
    const customers = useApp((s) => s.customers);
    const { due } = usePending();
    const [q, setQ] = useState('');
    const [adding, setAdding] = useState(false);
    const rows = useMemo(() => {
        const s = latin(q.trim().toLowerCase());
        return customers.map((c) => ({ ...c, due: c.due + (due.get(c.uuid) ?? 0) })).filter((c) => !s || latin(c.name.toLowerCase()).includes(s) || (c.phone ?? '').includes(s.replace(/^0/, ''))).sort((a, b) => b.due - a.due || a.name.localeCompare(b.name, 'bn'));
    }, [customers, due, q]);
    return <>
        <div className="head">{can('approve') && <a className="btn" href="#/due/old">{t('পুরোনো খাতা তুলুন', 'Bring in the old book')}</a>}<Btn onClick={() => setAdding(true)}><UserPlus size={20} />{t('নতুন কাস্টমার', 'New customer')}</Btn></div>
        <div className="sum-big"><span>{t('মোট পাওনা', 'All dues')}</span><b className="red">{taka(rows.reduce((a, c) => a + Math.max(0, c.due), 0))}</b></div>
        {customers.length > 0 && <Text type="search" value={q} onValue={setQ} placeholder={t('নাম বা মোবাইল দিয়ে খুঁজুন', 'Find by name or mobile')} />}
        {rows.length ? <div className="khata">{rows.slice(0, 200).map((c, i) => <div className="rule who" key={c.uuid} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') go(`due/${c.uuid}`); }} onClick={() => go(`due/${c.uuid}`)}><span>{digits(i + 1)}</span><div className="cut"><b>{c.name}</b> <span className="soft small">{c.phone && digits(c.phone.replace(/^880/, '0'))}</span>{c.due_date && c.due > 0 && <div className="soft small">{t(`দেবেন ${dateOf(c.due_date)}`, `Promised ${dateOf(c.due_date)}`)}</div>}</div><span className={`due ${c.due > 0 ? 'red' : 'soft'}`}>{c.due > 0 ? taka(c.due) : t('শোধ', 'Paid')}</span></div>)}</div>
            : <Empty icon={<BookOpenText size={42} />} title={q ? t('এই নামে কেউ নেই', 'Nobody by this name') : t('খাতা এখনো খালি', 'The book is empty')}>{!q && <p>{t('বিক্রির সময় “বাকি রাখুন” চাপলে কাস্টমার এখানে উঠবে।', 'Customers appear here when you keep a bill as due.')}</p>}</Empty>}
        {adding && <EditCustomer onClose={() => setAdding(false)} onDone={(c) => { setAdding(false); go(`due/${c.uuid}`); }} />}
    </>;
}

export function Receive({ customer, due, halkhata, onClose }: { customer: Customer; due: number; halkhata?: number; onClose: () => void }) {
    const [amount, setAmount] = useState<number | null>(null);
    const [method, setMethod] = useState<Method>('cash');
    const [date, setDate] = useState('');
    const [uuid] = useState(() => crypto.randomUUID());
    const [busy, run] = useBusy();
    const left = due - (amount ?? 0);
    const save = () => run(async () => {
        await api('POST', `customers/${customer.id}/receive`, { uuid, amount, method, due_date: left > 0 ? date || null : null, halkhata_id: halkhata });
        await sync();
        say(t(`${customer.name} থেকে ${taka(amount!)} জমা হলো।`, `${taka(amount!)} from ${customer.name} is saved.`));
        onClose();
    });
    return <Box title={t(`${customer.name} কত দিলেন?`, `How much did ${customer.name} pay?`)} onClose={onClose} foot={<Btn look="main" big busy={busy} disabled={!amount || left < 0} onClick={save}>{t('টাকা পেলাম', 'Received')} {amount ? taka(amount) : ''}</Btn>}>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); if (amount && left >= 0) void save(); }}>
            <Money autoFocus className="huge" value={amount} onValue={setAmount} aria-label={t('টাকা', 'Amount')} />
            <div className="chips"><button type="button" onClick={() => setAmount(due)}>{t('পুরোটা', 'All of it')} {taka(due)}</button></div>
            <Pick value={method} onValue={setMethod} options={(['cash', 'bkash', 'nagad', 'rocket'] as Method[]).map((m) => [m, methodName(m)])} />
            {left < 0 ? <p className="red">{t('বাকির চেয়ে বেশি লেখা হয়েছে।', 'This is more than the due.')}</p> : <div className="sum-big"><span>{t('বাকি থাকবে', 'Will be left')}</span><b>{taka(left)}</b></div>}
            {left > 0 && <Field label={t('বাকিটা কবে দেবেন?', 'When will the rest come?')} hint={t('না লিখলেও চলবে', 'Not required')}><DateBox value={date} onValue={setDate} min={todayYmd()} /></Field>}
            <button hidden />
        </form>
    </Box>;
}

export function EditCustomer({ customer, onClose, onDone }: { customer?: Customer; onClose: () => void; onDone: (c: Customer) => void }) {
    const wholesale = useApp((s) => !!s.me!.shop.plan?.features.wholesale);
    const [v, set] = useState({ uuid: customer?.uuid ?? crypto.randomUUID(), name: customer?.name ?? '', phone: customer?.phone?.replace(/^880/, '0') ?? '', address: customer?.address ?? '', tier: customer?.tier ?? 'retail', due_date: customer?.due_date ?? null, credit_limit: customer?.credit_limit ?? null, email: customer?.email ?? '', no_messages: customer?.no_messages ?? false });
    const messages = useApp((s) => s.me!.messages);
    const [old, setOld] = useState<number | null>(null);
    const [busy, run] = useBusy();
    const save = () => run(async () => { const r = await api<{ customer: Customer }>('POST', 'customers', { ...v, ...(messages ? { email: v.email || null } : { email: undefined, no_messages: undefined }), opening_due: customer ? undefined : old ?? 0 }); await sync(); onDone(r.customer); });
    return <Box title={customer ? t('কাস্টমারের তথ্য', 'Customer') : t('নতুন কাস্টমার', 'New customer')} onClose={onClose} foot={<Btn look="main" big busy={busy} disabled={!v.name.trim()} onClick={save}>{t('রাখুন', 'Save')}</Btn>}>
        <Field label={t('নাম', 'Name')}><Text autoFocus value={v.name} onValue={(name) => set({ ...v, name })} maxLength={120} /></Field>
        <Field label={t('মোবাইল', 'Mobile')}><Text value={v.phone} onValue={(phone) => set({ ...v, phone })} inputMode="tel" maxLength={20} /></Field>
        <Field label={t('ঠিকানা', 'Address')}><Text value={v.address} onValue={(address) => set({ ...v, address })} maxLength={190} /></Field>
        {wholesale && <Field label={t('কোন দামে নেন', 'Which price')}><Pick value={v.tier} onValue={(tier) => set({ ...v, tier })} options={[['retail', t('খুচরা', 'Retail')], ['wholesale', t('পাইকারি', 'Wholesale')]]} /></Field>}
        {can('approve') && <Field label={t('সর্বোচ্চ কত বাকি দেবেন', 'Credit limit')} hint={t('খালি রাখলে সীমা নেই', 'Empty means no limit')}><Money value={v.credit_limit} onValue={(credit_limit) => set({ ...v, credit_limit })} /></Field>}
        {messages?.includes('email') && <Field label={t('ইমেইল', 'E-mail')}><Text type="email" value={v.email} onValue={(email) => set({ ...v, email })} maxLength={190} /></Field>}
        {messages && <Check on={v.no_messages} onValue={(no_messages) => set({ ...v, no_messages })}>{t('মেসেজ চান না', 'Does not want messages')}</Check>}
        {!customer && <Field label={t('পুরোনো খাতায় বাকি ছিল', 'Due in the old book')} hint={t('না থাকলে খালি রাখুন', 'Leave empty if none')}><Money value={old} onValue={setOld} /></Field>}
    </Box>;
}
