import { Bell, BellRinging } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { digits, taka, when } from '../domain/format';
import { t } from '../lib/i18n';
import { APP, APP_PUSH } from '../lib/native';
import { startPush, stopPush } from '../lib/push';
import { api, get, keepMe } from '../lib/store';
import { Btn, Empty, Loaded, useBusy, useLoad } from '../ui/kit';

export interface NoticeList { new: number; web_key: string | null; app_push: boolean; push: boolean; notices: { id: number; kind: string; title_bn: string; title_en: string; body_bn: string; body_en: string; link: string | null; at: string; new: boolean }[] }

/** What the owner should know: the day's sums, cash that does not match, cancelled bills, changed prices. */
export function Notices() {
    const of = useLoad(() => api<NoticeList>('GET', 'notices'), []);
    const fresh = of.data?.new ?? 0;
    useEffect(() => { if (fresh) void api('POST', 'notices/seen').then(() => keepMe({ ...get().me!, notices: 0 })).catch(() => {}); }, [fresh]);
    return <div className="sheet-page slim"><div className="head"><h1 className="grow">{t('খবর', 'Notices')}</h1><a className="btn" href="#/settings/notices">{t('কোন খবর চান', 'Choose which')}</a></div>
        <Loaded of={of}>{(d) => <>{!d.push && <PushOffer list={d} onDone={(push) => of.setData({ ...d, push })} />}
            {d.notices.length ? <div className="panel"><table className="list"><tbody>{d.notices.map((n) => <tr key={n.id} className={n.link ? 'tap' : ''} onClick={() => { if (n.link) location.hash = '#/' + n.link; }}><td><b className={['void', 'cash'].includes(n.kind) ? 'red' : ''}>{t(n.title_bn, n.title_en)}</b>{n.new && <span className="tag warn"> {t('নতুন', 'New')}</span>}<div style={{ whiteSpace: 'pre-line' }}>{t(n.body_bn, n.body_en)}</div></td><td className="num soft small">{when(n.at)}</td></tr>)}</tbody></table></div>
                : <Empty icon={<Bell size={40} />} title={t('এখনো কোনো খবর নেই', 'Nothing yet')}><p>{t('দিনের হিসাব, বিল বাতিল, দাম বদল বা ক্যাশে গরমিল হলে এখানে আসবে।', 'The sums of the day, cancelled bills, changed prices and cash that does not match appear here.')}</p></Empty>}</>}</Loaded></div>;
}

export function PushOffer({ list, onDone }: { list: NoticeList; onDone: (on: boolean) => void }) {
    const [busy, run] = useBusy();
    if (APP ? !APP_PUSH || !list.app_push : !('Notification' in window) || !('PushManager' in window) || !list.web_key) return null;
    if (list.push) return <Btn busy={busy} onClick={() => run(async () => { await stopPush(); onDone(false); })}>{t('এই ডিভাইসে নোটিফিকেশন বন্ধ করুন', 'Stop notifications on this device')}</Btn>;
    return <div className="note row"><BellRinging size={24} /><span className="grow">{t('অ্যাপ বন্ধ থাকলেও এই ডিভাইসে খবর পাবেন।', 'Get the news on this device even when the app is closed.')}</span><Btn busy={busy} onClick={() => run(async () => { await startPush(list.web_key!); onDone(true); })}>{t('চালু করুন', 'Switch on')}</Btn></div>;
}

// ------------------------------------------------------------------ who did what

interface Row { id: number; by: string | null; system: boolean; action: string; subject: string | null; meta: Record<string, unknown> | null; at: string }
const ACTIONS = (): Record<string, string> => ({
    login: t('ঢুকেছেন', 'Signed in'), 'sale.void': t('বিল বাতিল', 'Cancelled a bill'), 'sale.return': t('মাল ফেরত নিয়েছেন', 'Took goods back'), 'sale.over_mrp': t('নির্ধারিত দামের বেশি নিয়েছেন', 'Sold above the fixed price'), 'price.change': t('দাম বদল', 'Changed a price'), 'product.create': t('নতুন মাল', 'New item'),
    'cash.close': t('ক্যাশ ক্লোজিং', 'Closed the cash'), 'account.adjust': t('অ্যাকাউন্ট মিলিয়েছেন', 'Corrected an account'), 'period.lock': t('হিসাব বন্ধ', 'Locked accounts'), 'staff.save': t('কর্মচারীর তথ্য', 'Staff changed'), 'device.block': t('ডিভাইস বন্ধ', 'Blocked a device'), 'device.allow': t('ডিভাইস চালু', 'Allowed a device'), 'device.branch': t('ডিভাইসের শাখা বদল', 'Moved a device'),
    'branch.save': t('শাখা', 'Branch'), 'customers.import': t('পুরোনো বাকি তোলা', 'Added old dues'), 'supplier.claim': t('সাপ্লায়ারকে ফেরত', 'Returned to a supplier'), 'offer.start': t('অফার শুরু', 'Started an offer'), 'offer.end': t('অফার শেষ', 'Ended an offer'), 'points.adjust': t('পয়েন্ট ঠিক করা', 'Corrected points'),
    'delivery.out': t('ডেলিভারি বেরিয়েছে', 'Delivery sent'), 'delivery.done': t('ডেলিভারির টাকা এসেছে', 'Delivery paid'), 'delivery.back': t('ডেলিভারি ফেরত', 'Delivery came back'), 'worker.save': t('কর্মচারীর বেতন', 'Salary set'), 'worker.earned': t('বেতন ধরা হয়েছে', 'Salary written'), 'worker.paid': t('বেতন দেওয়া', 'Salary paid'),
    'vat.on': t('VAT চালু', 'VAT on'), 'vat.off': t('VAT বন্ধ', 'VAT off'), export: t('তথ্য নামিয়েছেন', 'Downloaded data'), 'messages.rules': t('মেসেজের নিয়ম বদল', 'Changed message rules'), 'messages.offer': t('অফারের মেসেজ', 'Sent an offer'), 'shop.access': t('প্যাকেজ বদল', 'Package changed'),
});
const money = ['total', 'amount', 'from', 'to', 'salary', 'difference', 'retail', 'counted', 'expected'];
const details = (m: Row['meta']) => (m ? Object.entries(m).filter(([, v]) => typeof v === 'string' || typeof v === 'number').map(([k, v]) => (typeof v === 'number' ? (money.includes(k) ? taka(v) : digits(v)) : v)).join(' → ') : '');

export function Audit() {
    const [kind, setKind] = useState('');
    const [user, setUser] = useState(0);
    const [page, setPage] = useState(1);
    const of = useLoad(() => api<{ log: Row[]; more: boolean; people: { id: number; name: string }[] }>('GET', `audit?page=${page}${kind ? `&kind=${kind}` : ''}${user ? `&user=${user}` : ''}`), [kind, user, page]);
    const names = ACTIONS();
    return <Loaded of={of}>{(d) => <><div className="row wrap">
        <select className="input" style={{ width: 'auto' }} value={kind} onChange={(e) => { setKind(e.target.value); setPage(1); }} aria-label={t('কী কাজ', 'What')}><option value="">{t('সব কাজ', 'Everything')}</option><option value="sale">{t('বিল বাতিল ও ফেরত', 'Cancelled and returned')}</option><option value="price">{t('দাম বদল', 'Prices')}</option><option value="cash">{t('ক্যাশ', 'Cash')}</option><option value="staff">{t('কর্মচারী', 'Staff')}</option><option value="login">{t('কে কখন ঢুকেছেন', 'Sign-ins')}</option></select>
        <select className="input" style={{ width: 'auto' }} value={user} onChange={(e) => { setUser(+e.target.value); setPage(1); }} aria-label={t('কে', 'Who')}><option value={0}>{t('সবাই', 'Everybody')}</option>{d.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
        {d.log.length ? <div className="panel scroll"><table className="list"><thead><tr><th>{t('কখন', 'When')}</th><th>{t('কে', 'Who')}</th><th>{t('কী', 'What')}</th></tr></thead><tbody>{d.log.map((r) => <tr key={r.id}><td className="nowrap soft">{when(r.at)}</td><td>{r.system ? t('সফটওয়্যার', 'The software') : r.by}</td><td><b>{names[r.action] ?? r.action}</b> {r.subject}<div className="soft small">{r.action.startsWith('staff') && r.meta ? '' : details(r.meta)}</div></td></tr>)}</tbody></table></div> : <Empty title={t('এমন কিছু লেখা নেই', 'Nothing like this')} />}
        {(page > 1 || d.more) && <div className="row"><Btn disabled={page === 1} onClick={() => setPage(page - 1)}>{t('নতুনগুলো', 'Newer')}</Btn><span className="grow" /><Btn disabled={!d.more} onClick={() => setPage(page + 1)}>{t('আরও পুরোনো', 'Older')}</Btn></div>}</>}</Loaded>;
}
