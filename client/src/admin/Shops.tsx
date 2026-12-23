import { Storefront } from '@phosphor-icons/react';
import { useState } from 'react';
import { dateOf, digits, todayYmd, when } from '../domain/format';
import { t } from '../lib/i18n';
import { Box, Btn, Check, DateBox, Empty, Field, Loaded, say, Text, useBusy, useLoad } from '../ui/kit';
import { channelName } from './Channels';
import { api } from './session';

interface Shop { id: number; name: string; phone: string | null; source: string; license: string | null; plan_id: number | null; plan: string | null; status: string; access_until: string | null; writable: boolean; users: number; products: number; bills: number; created_at: string }

export function Shops() {
    const [q, setQ] = useState('');
    const [page, setPage] = useState(1);
    const of = useLoad(() => api<{ shops: Shop[]; more: boolean }>('GET', `admin/shops?q=${encodeURIComponent(q)}&page=${page}`), [q, page]);
    const [open, setOpen] = useState<Shop | null>(null);
    return <div className="sheet-page"><div className="head"><h1 className="grow">{t('দোকান', 'Shops')}</h1><div style={{ width: 280 }}><Text type="search" value={q} onValue={(x) => { setQ(x); setPage(1); }} placeholder={t('নাম, মোবাইল বা ইমেইল', 'Name, mobile or e-mail')} /></div></div>
        <Loaded of={of}>{(d) => (d.shops.length ? <><div className="panel scroll"><table className="list"><thead><tr><th>{t('দোকান', 'Shop')}</th><th>{t('প্যাকেজ', 'Package')}</th><th>{t('মেয়াদ', 'Until')}</th><th className="num">{t('লোক', 'People')}</th><th className="num">{t('মাল', 'Items')}</th><th className="num">{t('বিল', 'Bills')}</th></tr></thead><tbody>{d.shops.map((s) => <tr key={s.id} className="tap" onClick={() => setOpen(s)}><td><b>{s.name}</b><div className="soft small">{s.phone && digits(s.phone.replace(/^880/, '0'))} {s.source === 'geckox' ? `GeckoX ${s.license ?? ''}` : t('এখানে নিবন্ধন', 'Registered here')}</div></td><td>{s.plan ?? '—'}</td><td>{s.access_until && dateOf(s.access_until)} {s.status === 'suspended' ? <span className="tag bad">{t('স্থগিত', 'Suspended')}</span> : !s.writable && <span className="tag bad">{t('শেষ', 'Ended')}</span>}</td><td className="num">{digits(s.users)}</td><td className="num">{digits(s.products)}</td><td className="num">{digits(s.bills)}</td></tr>)}</tbody></table></div>
            <div className="row">{page > 1 && <Btn onClick={() => setPage(page - 1)}>{t('আগের পাতা', 'Previous')}</Btn>}{d.more && <Btn className="push" onClick={() => setPage(page + 1)}>{t('পরের পাতা', 'Next')}</Btn>}</div></>
            : <Empty icon={<Storefront size={42} />} title={q ? t('এমন দোকান নেই', 'No such shop') : t('এখনো কোনো দোকান নেই', 'No shops yet')} />)}</Loaded>
        {open && (open.source === 'geckox' ? <Box title={open.name} onClose={() => setOpen(null)}><p>{t('এই দোকানের প্যাকেজ ও মেয়াদ GeckoX-এর লাইসেন্স থেকে আসে। বদলাতে হলে লাইসেন্স প্যানেলে বদলান, এখানে নিজে থেকে আসবে।', 'The package and term of this shop come from its GeckoX licence. Change them in the licence panel; they arrive here by themselves.')}</p></Box> : <Access shop={open} onClose={() => setOpen(null)} onDone={() => { setOpen(null); of.again(); }} />)}</div>;
}

function Access({ shop, onClose, onDone }: { shop: Shop; onClose: () => void; onDone: () => void }) {
    const plans = useLoad(() => api<{ plans: { id: number; name_bn: string; name_en: string }[] }>('GET', 'admin/plans'), []);
    const [v, set] = useState({ plan_id: shop.plan_id ?? 0, access_until: shop.access_until ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date(shop.access_until)) : todayYmd(), suspended: shop.status === 'suspended', reason: '' });
    const [busy, run] = useBusy();
    return <Box title={shop.name} onClose={onClose} foot={<Btn look="main" big busy={busy} disabled={!v.reason.trim() || !v.plan_id} onClick={() => run(async () => { await api('PUT', `admin/shops/${shop.id}`, v); say(t('রাখা হয়েছে।', 'Saved.')); onDone(); })}>{t('রাখুন', 'Save')}</Btn>}>
        <Field label={t('প্যাকেজ', 'Package')}><select className="input" value={v.plan_id} onChange={(e) => set({ ...v, plan_id: +e.target.value })}><option value={0} disabled>—</option>{plans.data?.plans.map((p) => <option key={p.id} value={p.id}>{t(p.name_bn, p.name_en)}</option>)}</select></Field>
        <Field label={t('কবে পর্যন্ত চলবে', 'Runs until')}><DateBox value={v.access_until} onValue={(d) => d && set({ ...v, access_until: d })} /></Field>
        <Check on={v.suspended} onValue={(suspended) => set({ ...v, suspended })}>{t('স্থগিত রাখুন', 'Suspend')}</Check>
        <Field label={t('কেন বদলাচ্ছেন', 'Reason')} hint={t('লগে থাকবে', 'Kept in the log')}><Text value={v.reason} onValue={(reason) => set({ ...v, reason })} maxLength={190} /></Field></Box>;
}

interface Info { geckox: { ready: boolean; url: string; code: string }; mail: { ready: boolean }; internal: { channel: string; state: string; n: number }[]; log: { id: number; action: string; subject: string | null; at: string }[] }
export function System() {
    const of = useLoad(() => api<Info>('GET', 'admin/system'), []);
    const state = (ok: boolean) => <span className={`tag ${ok ? '' : 'warn'}`}>{ok ? t('চালু', 'Connected') : t('সেটআপ প্রয়োজন', 'Setup needed')}</span>;
    return <div className="sheet-page slim"><h1>{t('সিস্টেম', 'System')}</h1><Loaded of={of}>{(d) => <>
        <div className="panel"><table className="list"><tbody>
            <tr><td><b>GeckoX</b><div className="soft small">{t(`${d.geckox.url} থেকে লগইন, লাইসেন্স ও প্যাকেজ কেনা। প্রোডাক্ট কোড ${d.geckox.code}।`, `Sign-in, licence and buying through ${d.geckox.url}. Product code ${d.geckox.code}.`)}{!d.geckox.ready && <> {t('সার্ভারের .env-এ GECKOX_TOOL_SECRET বসান।', 'Set GECKOX_TOOL_SECRET in .env on the server.')}</>}</div></td><td className="num">{state(d.geckox.ready)}</td></tr>
            <tr><td><b>{t('ইমেইল (SMTP)', 'E-mail (SMTP)')}</b><div className="soft small">{t('পাসওয়ার্ড ভোলা ও OTP-র মেইল যায়।', 'For forgotten passwords and codes.')}{!d.mail.ready && <> {t('সার্ভারের .env-এ MAIL_ লাইনগুলো পূরণ করুন।', 'Fill in the MAIL_ lines in .env on the server.')}</>}</div></td><td className="num">{state(d.mail.ready)}</td></tr></tbody></table></div>
        <section className="panel pad"><h2>{t('আমাদের নিজস্ব মেসেজ, গত ৩০ দিন', 'Our own messages, last 30 days')}</h2>{d.internal.length ? <div className="settle">{d.internal.map((i) => <div key={i.channel + i.state}><span>{channelName(i.channel)} · {i.state === 'sent' ? t('গেছে', 'sent') : i.state === 'failed' ? t('যায়নি', 'failed') : i.state}</span><b>{digits(i.n)}</b></div>)}</div> : <p className="soft">{t('কোনো OTP বা সাপোর্ট মেসেজ যায়নি।', 'No codes or support messages were sent.')}</p>}</section>
        <section className="panel"><header><h2>{t('অ্যাডমিনের কাজের লগ', 'Log of the admins')}</h2></header>{d.log.length ? <table className="list"><tbody>{d.log.map((l) => <tr key={l.id}><td>{when(l.at)}</td><td>{({ 'branding.save': t('চেহারা বদলানো', 'Branding changed'), 'branding.revert': t('আগের চেহারা ফেরত', 'Branding restored'), 'plan.save': t('প্যাকেজ বদলানো', 'Package changed'), 'shop.access': t('দোকানের মেয়াদ বদলানো', 'Term of a shop changed') } as Record<string, string>)[l.action] ?? l.action}</td><td>{l.subject}</td></tr>)}</tbody></table> : <p className="soft" style={{ padding: 16 }}>{t('এখনো কিছু নেই।', 'Nothing yet.')}</p>}</section></>}</Loaded></div>;
}
