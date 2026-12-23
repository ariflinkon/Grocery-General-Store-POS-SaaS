import { Plus, UsersThree } from '@phosphor-icons/react';
import { useState } from 'react';
import { clock, dateOf, digits, monthOf, taka, todayYmd } from '../domain/format';
import { t } from '../lib/i18n';
import { api, can, useApp } from '../lib/store';
import type { Person } from '../lib/types';
import { Box, Btn, Check, DateBox, Empty, Field, Loaded, Money, Pick, say, Text, useBusy, useLoad } from '../ui/kit';
import { PAY, payName, type PayMethod } from './Supply';

type Status = 'here' | 'half' | 'leave' | 'absent';
interface Worker { id: number; name: string; phone: string | null; salary: number; joined_on: string | null; active: boolean; user_id: number | null; owed: number; earned: number | null; days: Record<string, { status: Status; in: string | null; out: string | null }> }
interface TeamData { month: string; workers: Worker[] }
const statusName = (s: Status) => ({ here: t('এসেছেন', 'Here'), half: t('আধবেলা', 'Half day'), leave: t('ছুটি', 'Leave'), absent: t('আসেননি', 'Absent') })[s];
const shift = (ym: string, by: number) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7); };
const lengthOf = (ym: string) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };

/** Who came today, and who is owed how much. */
export function Team() {
    const now = todayYmd().slice(0, 7);
    const [month, setMonth] = useState(now);
    const of = useLoad(() => api<TeamData>('GET', `team?month=${month}`), [month]);
    const [day, setDay] = useState(todayYmd());
    const [open, setOpen] = useState<Worker | 'new' | null>(null);
    const [pay, setPay] = useState<Worker | null>(null);
    const [busy, run] = useBusy();
    const mark = (w: Worker, status: Status | null) => run(async () => of.setData(await api('POST', 'team/days', { month, day, rows: [{ worker_id: w.id, status }] })));
    return <div className="sheet-page"><div className="head"><h1 className="grow">{t('হাজিরা ও বেতন', 'Attendance and pay')}</h1>{can('staff') && <Btn look="main" onClick={() => setOpen('new')}><Plus size={20} />{t('কর্মচারী যোগ করুন', 'Add a person')}</Btn>}</div>
        <div className="row wrap"><Btn onClick={() => { const m = shift(month, -1); setMonth(m); setDay(`${m}-01`); }}>{t('আগের মাস', 'Earlier')}</Btn><b style={{ minWidth: 130, textAlign: 'center' }}>{monthOf(month)}</b><Btn disabled={month >= now} onClick={() => { const m = shift(month, 1); setMonth(m); setDay(m === now ? todayYmd() : `${m}-01`); }}>{t('পরের মাস', 'Later')}</Btn></div>
        <Loaded of={of}>{({ workers }) => { const on = workers.filter((w) => w.active); return workers.length ? <>
            <section className="panel"><header><h2 className="grow">{t('কে এসেছেন', 'Who came')}</h2><DateBox value={day} min={`${month}-01`} max={month === now ? todayYmd() : `${month}-${lengthOf(month)}`} label={t('তারিখ', 'Date')} onValue={(d) => d && setDay(d)} /></header>
                {on.map((w) => { const x = w.days[day]; return <div className="dun" key={w.id}><div><b>{w.name}</b>{x?.in && <span className="soft small">{clock(x.in)}{x.out && ` – ${clock(x.out)}`}</span>}</div><span /><div className="acts chips">{(['here', 'half', 'leave', 'absent'] as const).map((s) => <button type="button" key={s} disabled={busy} aria-pressed={x?.status === s} onClick={() => mark(w, x?.status === s ? null : s)}>{statusName(s)}</button>)}</div></div>; })}</section>
            <section className="panel scroll"><header><h2>{monthOf(month)}</h2></header><table className="month"><thead><tr><th>{t('নাম', 'Name')}</th>{Array.from({ length: lengthOf(month) }, (_, i) => <th key={i}>{digits(i + 1)}</th>)}</tr></thead><tbody>{on.map((w) => <tr key={w.id}><th>{w.name}</th>{Array.from({ length: lengthOf(month) }, (_, i) => { const s = w.days[`${month}-${String(i + 1).padStart(2, '0')}`]?.status; return <td key={i} className={s} title={s && statusName(s)}>{s ? { here: '✓', half: '½', leave: t('ছু', 'L'), absent: '×' }[s] : ''}</td>; })}</tr>)}</tbody></table></section>
            <section className="panel scroll"><header><h2>{t('বেতন', 'Pay')}</h2></header><table className="list"><thead><tr><th>{t('নাম', 'Name')}</th><th className="num">{t('মাসে', 'Salary')}</th><th className="num no-phone">{t('এই মাসে এসেছেন', 'Days here')}</th><th className="num">{t('পাবেন', 'Owed')}</th></tr></thead><tbody>{workers.filter((w) => w.active || w.owed).map((w) => <tr key={w.id} className={can('staff') ? 'tap' : ''} onClick={() => can('staff') && setPay(w)}><td><b>{w.name}</b></td><td className="num">{taka(w.salary)}</td><td className="num no-phone">{digits(Object.values(w.days).reduce((a, d) => a + (d.status === 'here' ? 2 : d.status === 'half' ? 1 : 0), 0) / 2)}</td><td className="num money">{w.owed < 0 ? <>{taka(-w.owed)} <span className="soft small">{t('আগাম নিয়েছেন', 'in advance')}</span></> : taka(w.owed)}</td></tr>)}</tbody></table></section></>
            : <Empty icon={<UsersThree size={42} />} title={t('এখনো কোনো কর্মচারী লেখা হয়নি', 'Nobody is written here yet')}><p>{t('লগইন না থাকলেও কর্মচারীর হাজিরা ও বেতন রাখা যায়।', 'A person needs no login to be here.')}</p></Empty>; }}</Loaded>
        {open && <WorkerBox worker={open === 'new' ? null : open} month={month} onClose={() => setOpen(null)} onDone={(d) => { of.setData(d); setOpen(null); }} />}
        {pay && !open && <PayBox worker={pay} month={month} onEdit={() => { setOpen(pay); setPay(null); }} onClose={() => { setPay(null); of.again(); }} />}</div>;
}

function WorkerBox({ worker, month, onClose, onDone }: { worker: Worker | null; month: string; onClose: () => void; onDone: (d: TeamData) => void }) {
    const people = useLoad(() => api<{ staff: Person[] }>('GET', 'staff'), []);
    const [v, set] = useState({ name: worker?.name ?? '', phone: worker?.phone?.replace(/^880/, '0') ?? '', salary: worker?.salary ?? null as number | null, joined_on: worker?.joined_on ?? '', active: worker?.active ?? true, user_id: worker?.user_id ?? 0 });
    const [busy, run] = useBusy();
    return <Box title={worker?.name ?? t('নতুন কর্মচারী', 'New person')} onClose={onClose} foot={<Btn look="main" big busy={busy} disabled={!v.name.trim() || v.salary === null} onClick={() => run(async () => onDone(await api('POST', 'team', { ...v, id: worker?.id, month, phone: v.phone || null, joined_on: v.joined_on || null, user_id: v.user_id || null })))}>{t('রাখুন', 'Save')}</Btn>}>
        <Field label={t('নাম', 'Name')}><Text autoFocus value={v.name} onValue={(name) => set({ ...v, name })} maxLength={120} /></Field>
        <div className="grid2"><Field label={t('মাসের বেতন', 'Monthly salary')}><Money value={v.salary} onValue={(salary) => set({ ...v, salary })} /></Field><Field label={t('মোবাইল', 'Mobile')}><Text inputMode="tel" value={v.phone} onValue={(phone) => set({ ...v, phone })} maxLength={20} /></Field></div>
        <Field label={t('কবে থেকে', 'Since')}><DateBox value={v.joined_on} max={todayYmd()} onValue={(joined_on) => set({ ...v, joined_on })} /></Field>
        <Field label={t('কোন লগইন এনার', 'Their login')} hint={t('দিলে নিজের ফোন থেকে “এলাম” ও “গেলাম” চাপতে পারবেন', 'Lets them press “I am here” on their own phone')}><select className="input" value={v.user_id} onChange={(e) => set({ ...v, user_id: +e.target.value })}><option value={0}>{t('লগইন নেই', 'None')}</option>{people.data?.staff.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
        {worker && <Check on={v.active} onValue={(active) => set({ ...v, active })}>{t('এখনো কাজ করেন', 'Still works here')}</Check>}</Box>;
}

interface Entry { id: number; type: 'earned' | 'paid'; month: string | null; amount: number; balance: number; note: string | null; at: string }
function PayBox({ worker: w, month, onClose, onEdit }: { worker: Worker; month: string; onClose: () => void; onEdit: () => void }) {
    const of = useLoad(() => api<{ entries: Entry[] }>('GET', `team/${w.id}`), [w.id]);
    const [earned, setEarned] = useState<number | null>(() => { const off = Object.values(w.days).reduce((a, d) => a + (d.status === 'absent' ? 2 : d.status === 'half' ? 1 : 0), 0); return Math.round((w.salary * (1 - off / 2 / lengthOf(month))) / 100) * 100; });
    const [amount, setAmount] = useState<number | null>(null);
    const [from, setFrom] = useState<PayMethod>('cash');
    const [uuid, setUuid] = useState(() => crypto.randomUUID());
    const [busy, run] = useBusy();
    const send = (body: object, done: string) => run(async () => { of.setData(await api('POST', `team/${w.id}/pay`, { uuid, ...body })); setUuid(crypto.randomUUID()); setAmount(null); say(done); });
    return <Box title={w.name} onClose={onClose}><Loaded of={of}>{({ entries }) => { const left = entries.at(-1)?.balance ?? 0; const written = entries.some((e) => e.type === 'earned' && e.month === month); return <>
        <div className="sum-big"><span>{left < 0 ? t('আগাম নিয়েছেন', 'Took in advance') : t('পাবেন', 'Owed')}</span><b>{taka(Math.abs(left))}</b></div>
        {written ? <p className="soft">{t(`${monthOf(month)} মাসের বেতন ধরা হয়েছে।`, `The salary of ${monthOf(month)} is written.`)}</p> : <div className="row" style={{ alignItems: 'end' }}><div className="grow"><Field label={t(`${monthOf(month)} মাসের বেতন`, `Salary of ${monthOf(month)}`)} hint={t('না আসা দিনের টাকা বাদ দিয়ে, বদলাতে পারেন', 'Days absent are taken off. You can change it.')}><Money value={earned} onValue={setEarned} /></Field></div><Btn busy={busy} disabled={!earned} onClick={() => send({ type: 'earned', amount: earned, month }, t('বেতন ধরা হয়েছে।', 'Written.'))}>{t('বেতন ধরুন', 'Write it')}</Btn></div>}
        <Field label={t('এখন কত দিচ্ছেন', 'Paying now')} hint={t('বেতনের আগেও দেওয়া যায়, আগাম হিসেবে থাকবে', 'Also before the salary, as an advance')}><Money value={amount} onValue={setAmount} /></Field>
        {!!amount && <Pick value={from} onValue={setFrom} options={PAY.filter((m) => m !== 'card').map((m) => [m, payName(m)])} />}
        <div className="row"><Btn onClick={onEdit}>{t('তথ্য বদলান', 'Edit')}</Btn><Btn look="main" className="grow" busy={busy} disabled={!amount} onClick={() => send({ type: 'paid', amount, account: from }, t('টাকা দেওয়া লেখা হয়েছে।', 'Written.'))}>{amount ? t(`${taka(amount)} দিলাম`, `Paid ${taka(amount)}`) : t('টাকা দিলাম', 'Paid')}</Btn></div>
        {entries.length > 0 && <table className="list"><tbody>{[...entries].reverse().map((e) => <tr key={e.id}><td>{e.type === 'earned' ? t(`বেতন, ${monthOf(e.month!)}`, `Salary, ${monthOf(e.month!)}`) : t('দেওয়া হয়েছে', 'Paid')}<div className="soft small">{dateOf(e.at)}{e.note && ` · ${e.note}`}</div></td><td className="num money">{taka(Math.abs(e.amount))}</td><td className="num soft">{taka(e.balance)}</td></tr>)}</tbody></table>}</>; }}</Loaded></Box>;
}

/** Two buttons for a person with a login. The server's clock counts, not the phone's. */
export function Clock() {
    const on = useApp((s) => !!s.me!.shop.plan?.features.staff_pay);
    const of = useLoad(() => (on ? api<{ worker: { name: string; in: string | null; out: string | null } | null }>('GET', 'team/clock') : Promise.resolve({ worker: null })), [on]);
    const [busy, run] = useBusy();
    const w = of.data?.worker;
    if (!w) return null;
    const press = (goes: boolean) => run(async () => of.setData(await api('POST', 'team/clock', { go: goes })));
    return <div className="panel pad row wrap"><span className="grow">{!w.in ? t('আজ এখনো হাজিরা দেননি।', 'You are not marked as here today.') : w.out ? t(`আজ ${clock(w.in)} থেকে ${clock(w.out)} পর্যন্ত ছিলেন।`, `Here today from ${clock(w.in)} to ${clock(w.out)}.`) : t(`আজ ${clock(w.in)}-এ এসেছেন।`, `You came at ${clock(w.in)}.`)}</span>{!w.in ? <Btn look="go" busy={busy} onClick={() => press(false)}>{t('এলাম', 'I am here')}</Btn> : <Btn busy={busy} onClick={() => press(true)}>{t('গেলাম', 'I am leaving')}</Btn>}</div>;
}
