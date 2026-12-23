import { BookOpenText, UserPlus, WhatsappLogo } from '@phosphor-icons/react';
import { useMemo, useState } from 'react';
import { dateOf, digits, latin, taka, todayYmd, when } from '../domain/format';
import { dueText, waLink } from '../domain/share';
import { t } from '../lib/i18n';
import { methodName } from '../lib/receipt';
import { api, useApp, usePending } from '../lib/store';
import { sync } from '../lib/sync';
import type { Customer, Method } from '../lib/types';
import { Box, Btn, DateBox, Empty, Field, go, Loaded, Money, Pick, say, Text, useBusy, useLoad } from '../ui/kit';

interface Entry { id: number; type: string; amount: number; balance: number; memo_no: string | null; note: string | null; at: string }

export function Due({ uuid }: { uuid?: string }) {
    const customers = useApp((s) => s.customers);
    const { due } = usePending();
    const [q, setQ] = useState('');
    const [adding, setAdding] = useState(false);
    const one = customers.find((c) => c.uuid === uuid);
    const rows = useMemo(() => {
        const s = latin(q.trim().toLowerCase());
        return customers.map((c) => ({ ...c, due: c.due + (due.get(c.uuid) ?? 0) })).filter((c) => !s || latin(c.name.toLowerCase()).includes(s) || (c.phone ?? '').includes(s.replace(/^0/, ''))).sort((a, b) => b.due - a.due || a.name.localeCompare(b.name, 'bn'));
    }, [customers, due, q]);
    if (one) return <Page customer={one} />;
    return <div className="sheet-page slim">
        <div className="head"><h1 className="grow">{t('বাকির খাতা', 'Due book')}</h1><Btn onClick={() => setAdding(true)}><UserPlus size={20} />{t('নতুন কাস্টমার', 'New customer')}</Btn></div>
        <div className="sum-big"><span>{t('মোট পাওনা', 'All dues')}</span><b className="red">{taka(rows.reduce((a, c) => a + Math.max(0, c.due), 0))}</b></div>
        {customers.length > 0 && <Text type="search" value={q} onValue={setQ} placeholder={t('নাম বা মোবাইল দিয়ে খুঁজুন', 'Find by name or mobile')} />}
        {rows.length ? <div className="khata">{rows.slice(0, 200).map((c, i) => <div className="rule who" key={c.uuid} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') go(`due/${c.uuid}`); }} onClick={() => go(`due/${c.uuid}`)}><span>{digits(i + 1)}</span><div className="cut"><b>{c.name}</b> <span className="soft small">{c.phone && digits(c.phone.replace(/^880/, '0'))}</span>{c.due_date && c.due > 0 && <div className="soft small">{t(`দেবেন ${dateOf(c.due_date)}`, `Promised ${dateOf(c.due_date)}`)}</div>}</div><span className={`due ${c.due > 0 ? 'red' : 'soft'}`}>{c.due > 0 ? taka(c.due) : t('শোধ', 'Paid')}</span></div>)}</div>
            : <Empty icon={<BookOpenText size={42} />} title={q ? t('এই নামে কেউ নেই', 'Nobody by this name') : t('খাতা এখনো খালি', 'The book is empty')}>{!q && <p>{t('বিক্রির সময় “বাকি রাখুন” চাপলে কাস্টমার এখানে উঠবে।', 'Customers appear here when you keep a bill as due.')}</p>}</Empty>}
        {adding && <EditCustomer onClose={() => setAdding(false)} onDone={(c) => { setAdding(false); go(`due/${c.uuid}`); }} />}
    </div>;
}

function Page({ customer: c }: { customer: Customer }) {
    const share = useApp((s) => s.me!.share);
    const shop = useApp((s) => s.me!.shop);
    const pending = usePending().due.get(c.uuid) ?? 0;
    const [open, setOpen] = useState<'' | 'receive' | 'edit'>('');
    const book = useLoad(() => (c.id ? api<{ customer: Customer; entries: Entry[] }>('GET', `customers/${c.id}`) : Promise.reject(new Error())), [c.id], c.due);
    const due = c.due + pending;
    const name = (e: Entry) => ({ opening: t('আগের খাতার বাকি', 'From the old book'), sale: `${t('মেমো', 'Memo')} ${e.memo_no}`, sale_void: `${t('বাতিল', 'Cancelled')} ${e.memo_no}`, return: t('মাল ফেরত', 'Goods returned'), receive: t('টাকা দিলেন', 'Paid') } as Record<string, string>)[e.type] ?? e.type;
    const remind = () => { void api('POST', 'shared', { kind: 'due' }).catch(() => {}); window.open(waLink(dueText(shop.name, c.name, due), c.phone), '_blank', 'noopener'); };
    return <div className="sheet-page slim">
        <a href="#/due">{t('← খাতার সূচি', '← The whole book')}</a>
        <div className="head"><div className="grow"><h1>{c.name}</h1><span className="soft">{[c.phone && digits(c.phone.replace(/^880/, '0')), c.address].filter(Boolean).join(' · ')}</span></div><Btn look="bare" onClick={() => setOpen('edit')}>{t('ঠিক করুন', 'Edit')}</Btn></div>
        <div className="sum-big"><span>{due > 0 ? t('বাকি আছে', 'Owes') : t('কোনো বাকি নেই', 'Owes nothing')}</span><b className={due > 0 ? 'red' : ''}>{taka(due)}</b></div>
        {due > 0 && <div className="row wrap twin"><Btn look="go" big className="grow" onClick={() => setOpen('receive')}>{t('টাকা পেলাম', 'Received money')}</Btn>{share && <Btn big onClick={remind}><WhatsappLogo size={24} />{t('WhatsApp-এ তাগাদা', 'Remind on WhatsApp')}</Btn>}</div>}
        {pending > 0 && <p className="note">{t(`${taka(pending)} এখনো জমা হয়নি, ইন্টারনেট এলে খাতায় উঠবে।`, `${taka(pending)} is not sent yet and will be written when there is internet.`)}</p>}
        <Loaded of={book}>{(d) => d.entries.length ? <div className="khata">
            <div className="rule top"><span>{t('তারিখ', 'Date')}</span><span>{t('বিবরণ', 'What')}</span><span className="num given">{t('বাকি নিলেন', 'Took')}</span><span className="num given">{t('দিলেন', 'Paid')}</span><span className="num only-phone">{t('টাকা', 'Taka')}</span><span className="num">{t('রইল', 'Left')}</span></div>
            {[...d.entries].reverse().map((e) => <div className="rule" key={e.id}><span title={when(e.at)}>{dateOf(e.at).replace(/[,\s]*(\d{4}|[০-৯]{4})$/, '')}</span><div>{name(e)}{e.note && <span className="soft small"> · {e.note}</span>}</div><span className="num given">{e.amount > 0 ? taka(e.amount) : ''}</span><span className="num given">{e.amount < 0 ? taka(-e.amount) : ''}</span><span className={`num only-phone ${e.amount < 0 ? 'paid' : ''}`}>{e.amount < 0 ? taka(e.amount) : `+${taka(e.amount)}`}</span><span className="num">{taka(e.balance)}</span></div>)}
        </div> : <Empty title={t('এই পাতায় এখনো কিছু লেখা নেই', 'Nothing on this page yet')} />}</Loaded>
        {open === 'receive' && <Receive customer={c} due={c.due} onClose={() => setOpen('')} />}
        {open === 'edit' && <EditCustomer customer={c} onClose={() => setOpen('')} onDone={() => setOpen('')} />}
    </div>;
}

function Receive({ customer, due, onClose }: { customer: Customer; due: number; onClose: () => void }) {
    const [amount, setAmount] = useState<number | null>(null);
    const [method, setMethod] = useState<Method>('cash');
    const [date, setDate] = useState('');
    const [uuid] = useState(() => crypto.randomUUID());
    const [busy, run] = useBusy();
    const left = due - (amount ?? 0);
    const save = () => run(async () => {
        await api('POST', `customers/${customer.id}/receive`, { uuid, amount, method, due_date: left > 0 ? date || null : null });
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

function EditCustomer({ customer, onClose, onDone }: { customer?: Customer; onClose: () => void; onDone: (c: Customer) => void }) {
    const wholesale = useApp((s) => !!s.me!.shop.plan?.features.wholesale);
    const [v, set] = useState({ uuid: customer?.uuid ?? crypto.randomUUID(), name: customer?.name ?? '', phone: customer?.phone?.replace(/^880/, '0') ?? '', address: customer?.address ?? '', tier: customer?.tier ?? 'retail', due_date: customer?.due_date ?? null });
    const [old, setOld] = useState<number | null>(null);
    const [busy, run] = useBusy();
    const save = () => run(async () => { const r = await api<{ customer: Customer }>('POST', 'customers', { ...v, opening_due: customer ? undefined : old ?? 0 }); await sync(); onDone(r.customer); });
    return <Box title={customer ? t('কাস্টমারের তথ্য', 'Customer') : t('নতুন কাস্টমার', 'New customer')} onClose={onClose} foot={<Btn look="main" big busy={busy} disabled={!v.name.trim()} onClick={save}>{t('রাখুন', 'Save')}</Btn>}>
        <Field label={t('নাম', 'Name')}><Text autoFocus value={v.name} onValue={(name) => set({ ...v, name })} maxLength={120} /></Field>
        <Field label={t('মোবাইল', 'Mobile')}><Text value={v.phone} onValue={(phone) => set({ ...v, phone })} inputMode="tel" maxLength={20} /></Field>
        <Field label={t('ঠিকানা', 'Address')}><Text value={v.address} onValue={(address) => set({ ...v, address })} maxLength={190} /></Field>
        {wholesale && <Field label={t('কোন দামে নেন', 'Which price')}><Pick value={v.tier} onValue={(tier) => set({ ...v, tier })} options={[['retail', t('খুচরা', 'Retail')], ['wholesale', t('পাইকারি', 'Wholesale')]]} /></Field>}
        {!customer && <Field label={t('পুরোনো খাতায় বাকি ছিল', 'Due in the old book')} hint={t('না থাকলে খালি রাখুন', 'Leave empty if none')}><Money value={old} onValue={setOld} /></Field>}
    </Box>;
}
