import { Moped, Phone } from '@phosphor-icons/react';
import { useState } from 'react';
import { digits, taka, when } from '../domain/format';
import { t } from '../lib/i18n';
import { api, can, useApp } from '../lib/store';
import { sync } from '../lib/sync';
import { Box, Btn, Empty, Field, Loaded, Pick, Text, useBusy, useLoad } from '../ui/kit';
import { PAY, payName, type PayMethod } from './Supply';

interface Row { id: number; status: 'waiting' | 'out' | 'done' | 'back'; name: string; phone: string | null; address: string; charge: number; cod: number; rider: string | null; note: string | null; paid_to: PayMethod | null; at: string; done_at: string | null; sale_id: number; memo_no: string; total: number; items: number }
interface List { deliveries: Row[]; riders: string[] }

export function Deliveries() {
    const synced = useApp((s) => s.syncedAt);
    const of = useLoad(() => api<List>('GET', 'deliveries'), [], synced);
    const [open, setOpen] = useState<{ row: Row; to: 'out' | 'done' | 'back' } | null>(null);
    return <Loaded of={of}>{(d) => {
        const at = (s: Row['status']) => d.deliveries.filter((x) => x.status === s);
        const old = d.deliveries.filter((x) => x.status === 'done' || x.status === 'back');
        const card = (x: Row) => <div className="dun" key={x.id}><div><b>{x.name}</b><span>{x.address}</span><span className="soft small"><a href={`#/bills/${x.sale_id}`}>{x.memo_no}</a> · {t(`${digits(x.items)} রকম মাল`, `${x.items} items`)} · {when(x.at)}{x.rider && ` · ${x.rider}`}{x.note && ` · ${x.note}`}</span></div>
            <div className="num"><span className="soft small">{t('আনতে হবে', 'To collect')}</span><div className="amount">{taka(x.cod + x.charge)}</div></div>
            <div className="acts">{x.phone && <a className="btn" href={`tel:+${x.phone}`} aria-label={t(`${x.name}-কে ফোন`, `Call ${x.name}`)}><Phone size={20} /></a>}{can('void') && <Btn look="bad" onClick={() => setOpen({ row: x, to: 'back' })}>{t('নেয়নি', 'Refused')}</Btn>}{x.status === 'waiting' ? <Btn look="main" onClick={() => setOpen({ row: x, to: 'out' })}>{t('পাঠালাম', 'Sent out')}</Btn> : <Btn look="go" onClick={() => setOpen({ row: x, to: 'done' })}>{x.cod + x.charge > 0 ? t('টাকা পেলাম', 'Money received') : t('পৌঁছেছে', 'Delivered')}</Btn>}</div></div>;
        const owing = at('out').reduce((a, x) => a + x.cod + x.charge, 0);
        return d.deliveries.length ? <>
            {at('waiting').length > 0 && <section className="panel"><header><h2>{t(`পাঠাতে হবে, ${digits(at('waiting').length)}টি`, `To send, ${at('waiting').length}`)}</h2></header>{at('waiting').map(card)}</section>}
            {at('out').length > 0 && <section className="panel"><header><h2 className="grow">{t(`পথে আছে, ${digits(at('out').length)}টি`, `On the way, ${at('out').length}`)}</h2><span>{t('ডেলিভারিম্যানের কাছে', 'With the riders')} <b>{taka(owing)}</b></span></header>{at('out').map(card)}</section>}
            {old.length > 0 && <section className="panel"><header><h2>{t('শেষ হয়েছে', 'Finished')}</h2></header><table className="list"><tbody>{old.map((x) => <tr key={x.id}><td><b>{x.name}</b> <a href={`#/bills/${x.sale_id}`} className="small">{x.memo_no}</a><div className="soft small">{x.done_at && when(x.done_at)}{x.rider && ` · ${x.rider}`}</div></td><td className="num">{x.status === 'back' ? <span className="tag bad">{t('ফেরত এসেছে', 'Came back')}</span> : <><span className="money">{taka(x.cod + x.charge)}</span>{x.paid_to && <div className="soft small">{payName(x.paid_to)}</div>}</>}</td></tr>)}</tbody></table></section>}
            {open && <Move key={open.row.id + open.to} {...open} riders={d.riders} onClose={() => setOpen(null)} onDone={(n) => { of.setData(n); setOpen(null); void sync(); }} />}</>
            : <Empty icon={<Moped size={42} />} title={t('কোনো ডেলিভারি নেই', 'No deliveries')}><p>{t('টাকা নেওয়ার পাতায় “বাড়িতে পৌঁছে দেব” চাপলে এখানে আসবে।', 'Press “Deliver to the home” while taking the money.')}</p></Empty>; }}</Loaded>;
}

function Move({ row, to, riders, onClose, onDone }: { row: Row; to: 'out' | 'done' | 'back'; riders: string[]; onClose: () => void; onDone: (d: List) => void }) {
    const [rider, setRider] = useState(row.rider ?? riders[0] ?? '');
    const [account, setAccount] = useState<PayMethod>('cash');
    const [reason, setReason] = useState('');
    const [busy, run] = useBusy();
    const sum = row.cod + row.charge;
    const send = () => run(async () => onDone(await api('POST', `deliveries/${row.id}`, { to, rider: rider.trim() || null, account, reason })));
    if (to === 'out') return <Box title={t('কে নিয়ে যাচ্ছেন?', 'Who takes it?')} onClose={onClose} foot={<Btn look="main" big busy={busy} onClick={send}>{t('পাঠালাম', 'Sent out')}</Btn>}><Field label={t('ডেলিভারিম্যানের নাম', 'Name of the rider')}><Text autoFocus value={rider} onValue={setRider} maxLength={120} /></Field>{riders.length > 1 && <div className="chips">{riders.map((r) => <button type="button" key={r} onClick={() => setRider(r)}>{r}</button>)}</div>}{sum > 0 && <p>{t(`${taka(sum)} আনতে বলুন।`, `They bring back ${taka(sum)}.`)}</p>}</Box>;
    if (to === 'done') return <Box title={row.name} onClose={onClose} foot={<Btn look="main" big busy={busy} onClick={send}>{sum > 0 ? t(`${taka(sum)} পেলাম`, `Received ${taka(sum)}`) : t('পৌঁছেছে', 'Delivered')}</Btn>}>
        {row.cod > 0 && <div className="sum-big"><span>{t('মালের টাকা', 'For the goods')}</span><b>{taka(row.cod)}</b></div>}{row.charge > 0 && <p>{t('ডেলিভারি চার্জ', 'Delivery charge')} <b>{taka(row.charge)}</b></p>}{sum > 0 && <Field label={t('কোথায় এল', 'Where did it come in')}><Pick value={account} onValue={setAccount} options={PAY.map((m) => [m, payName(m)])} /></Field>}</Box>;
    return <Box title={t('মাল ফেরত এসেছে?', 'Did the goods come back?')} onClose={onClose} foot={<Btn look="bad" big busy={busy} disabled={!reason.trim()} onClick={send}>{t('বিল বাতিল করুন', 'Cancel the bill')}</Btn>}><p>{t('পুরো বিল বাতিল হবে, মাল স্টকে ফিরবে।', 'The whole bill is cancelled and the goods go back to stock.')}</p><Field label={t('কেন?', 'Why?')}><Text autoFocus value={reason} onValue={setReason} maxLength={190} /></Field><div className="chips">{[t('বাড়িতে কেউ ছিল না', 'Nobody at home'), t('নিতে চাননি', 'Did not want it'), t('ঠিকানা ভুল', 'Wrong address')].map((r) => <button type="button" key={r} onClick={() => setReason(r)}>{r}</button>)}</div></Box>;
}
