import { Storefront } from '@phosphor-icons/react';
import { useState } from 'react';
import { dateOf, digits, todayYmd, when } from '../domain/format';
import { t } from '../lib/i18n';
import { Box, Btn, Check, DateBox, Empty, Field, Loaded, NumberBox, say, Text, useBusy, useLoad } from '../ui/kit';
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

interface Info { backup: { at: string; size: number; count: number } | null; geckox: { ready: boolean; url: string; code: string }; mail: { ready: boolean }; internal: { channel: string; state: string; n: number }[]; log: { id: number; action: string; subject: string | null; at: string }[] }
export function System() {
    const of = useLoad(() => api<Info>('GET', 'admin/system'), []);
    const state = (ok: boolean) => <span className={`tag ${ok ? '' : 'warn'}`}>{ok ? t('চালু', 'Connected') : t('সেটআপ প্রয়োজন', 'Setup needed')}</span>;
    const more = useLoad(() => api<Services>('GET', 'admin/services'), []);
    return <div className="sheet-page slim"><h1>{t('সিস্টেম', 'System')}</h1><Loaded of={of}>{(d) => <>
        <div className="panel"><table className="list"><tbody>
            <tr><td><b>GeckoX</b><div className="soft small">{t(`${d.geckox.url} থেকে লগইন, লাইসেন্স ও প্যাকেজ কেনা। প্রোডাক্ট কোড ${d.geckox.code}।`, `Sign-in, licence and buying through ${d.geckox.url}. Product code ${d.geckox.code}.`)}{!d.geckox.ready && <> {t('সার্ভারের .env-এ GECKOX_TOOL_SECRET বসান।', 'Set GECKOX_TOOL_SECRET in .env on the server.')}</>}</div></td><td className="num">{state(d.geckox.ready)}</td></tr>
            <tr><td><b>{t('ইমেইল (SMTP)', 'E-mail (SMTP)')}</b><div className="soft small">{t('পাসওয়ার্ড ভোলা ও OTP-র মেইল যায়।', 'For forgotten passwords and codes.')}{!d.mail.ready && <> {t('সার্ভারের .env-এ MAIL_ লাইনগুলো পূরণ করুন।', 'Fill in the MAIL_ lines in .env on the server.')}</>}</div></td><td className="num">{state(d.mail.ready)}</td></tr>
            <tr><td><b>{t('দৈনিক ব্যাকআপ', 'Daily backup')}</b><div className="soft small">{d.backup ? t(`শেষ ব্যাকআপ ${when(d.backup.at)}, ${digits((d.backup.size / 1048576).toFixed(1))} MB। সার্ভারে শেষ ${digits(d.backup.count)}টি রাখা আছে।`, `Last one ${when(d.backup.at)}, ${(d.backup.size / 1048576).toFixed(1)} MB. ${d.backup.count} kept on the server.`) : t('এখনো কোনো ব্যাকআপ হয়নি। সার্ভারের cron চালু আছে কিনা দেখুন।', 'No backup yet. Check the cron job of the server.')}</div></td><td className="num">{state(!!d.backup && Date.now() - +new Date(d.backup.at) < 36 * 3600_000)}</td></tr></tbody></table></div>
        <Password />
        <Loaded of={more}>{(m) => <Extra now={m} onData={more.setData} />}</Loaded>
        <section className="panel pad"><h2>{t('আমাদের নিজস্ব মেসেজ, গত ৩০ দিন', 'Our own messages, last 30 days')}</h2>{d.internal.length ? <div className="settle">{d.internal.map((i) => <div key={i.channel + i.state}><span>{channelName(i.channel)} · {i.state === 'sent' ? t('গেছে', 'sent') : i.state === 'failed' ? t('যায়নি', 'failed') : i.state}</span><b>{digits(i.n)}</b></div>)}</div> : <p className="soft">{t('কোনো OTP বা সাপোর্ট মেসেজ যায়নি।', 'No codes or support messages were sent.')}</p>}</section>
        <section className="panel"><header><h2>{t('অ্যাডমিনের কাজের লগ', 'Log of the admins')}</h2></header>{d.log.length ? <table className="list"><tbody>{d.log.map((l) => <tr key={l.id}><td>{when(l.at)}</td><td>{({ 'branding.save': t('চেহারা বদলানো', 'Branding changed'), 'branding.revert': t('আগের চেহারা ফেরত', 'Branding restored'), 'plan.save': t('প্যাকেজ বদলানো', 'Package changed'), 'provider.save': t('মেসেজের সার্ভিস বসানো', 'Message service saved'), 'provider.test': t('টেস্ট মেসেজ', 'Test message'), 'provider.drop': t('মেসেজের সার্ভিস সরানো', 'Message service removed'), 'texts.save': t('মেসেজের লেখা বদলানো', 'Wording changed'), 'messages.limit': t('খরচের সীমা বদলানো', 'Cost limit changed'), 'ai.on': t('AI চালু', 'AI on'), 'ai.off': t('AI বন্ধ বা বদলানো', 'AI off or changed'), 'firebase.save': t('Firebase বসানো', 'Firebase saved'), 'firebase.drop': t('Firebase সরানো', 'Firebase removed'), 'admin.password': t('নিজের পাসওয়ার্ড বদলানো', 'Own password changed'), 'shop.access': t('দোকানের মেয়াদ বদলানো', 'Term of a shop changed') } as Record<string, string>)[l.action] ?? l.action}</td><td>{l.subject}</td></tr>)}</tbody></table> : <p className="soft" style={{ padding: 16 }}>{t('এখনো কিছু নেই।', 'Nothing yet.')}</p>}</section></>}</Loaded></div>;
}

function Password() {
    const [now, setNow] = useState('');
    const [next, setNext] = useState('');
    const [busy, run] = useBusy();
    return <section className="panel pad stack"><h2>{t('আপনার পাসওয়ার্ড', 'Your password')}</h2>
        <div className="grid2"><Field label={t('এখনকার পাসওয়ার্ড', 'Present password')}><Text type="password" autoComplete="current-password" value={now} onValue={setNow} /></Field><Field label={t('নতুন পাসওয়ার্ড', 'New password')} hint={t('অন্তত ১২ অক্ষর। অন্য জায়গার লগইন বন্ধ হয়ে যাবে।', 'At least 12 characters. Sign-ins elsewhere will end.')}><Text type="password" autoComplete="new-password" value={next} onValue={setNext} maxLength={72} /></Field></div>
        <div className="row"><span className="grow" /><Btn look="main" busy={busy} disabled={!now || next.length < 12} onClick={() => run(async () => { await api('PUT', 'admin/password', { now, next }); setNow(''); setNext(''); say(t('পাসওয়ার্ড বদলানো হয়েছে।', 'The password was changed.')); })}>{t('পাসওয়ার্ড বদলান', 'Change password')}</Btn></div></section>;
}

interface Services { ai: { on: boolean; key: boolean; daily: number; uses: number; tokens_in: number; tokens_out: number }; push: { app: boolean } }
function Extra({ now, onData }: { now: Services; onData: (d: Services) => void }) {
    const [on, setOn] = useState(now.ai.on);
    const [key, setKey] = useState('');
    const [daily, setDaily] = useState<number | null>(now.ai.daily);
    const [account, setAccount] = useState('');
    const [busy, run] = useBusy();
    const firebase = (value: string | null) => run(async () => { onData(await api('PUT', 'admin/services/firebase', { account: value })); setAccount(''); say(t('রাখা হয়েছে।', 'Saved.')); });
    return <><section className="panel pad stack"><div className="head"><h2 className="grow">{t('AI: মুখে প্রশ্ন ও চালান পড়া', 'AI: spoken questions and reading of bills')}</h2><span className={`tag ${now.ai.key ? '' : 'warn'}`}>{!now.ai.key ? t('সেটআপ প্রয়োজন', 'Setup needed') : now.ai.on ? t('চালু', 'On') : t('বন্ধ', 'Off')}</span></div>
        <p className="soft small">{t('বন্ধ থাকলে দোকান এর কিছুই দেখে না। চালু থাকলে প্রশ্ন ও চালানের ছবি Anthropic-এর API-তে যায় এবং সেখানে ৩০ দিন থাকে।', 'While it is off, shops see nothing of it. While it is on, questions and photos go to the API of Anthropic, which keeps them for 30 days.')}</p>
        <div className="grid2"><Field label="Anthropic API key" hint={now.ai.key ? t('রাখা আছে। না বদলালে খালি রাখুন।', 'Saved. Leave empty to keep it.') : undefined}><Text type="password" autoComplete="off" value={key} onValue={setKey} /></Field><Field label={t('এক দোকান দিনে কতবার', 'Uses per shop in a day')}><NumberBox places={0} value={daily} onValue={setDaily} /></Field></div>
        <div className="row"><div className="grow"><Check on={on} onValue={setOn}>{t('সব দোকানে চালু', 'On for all shops')}</Check></div><Btn look="main" busy={busy} disabled={!daily || (on && !now.ai.key && !key)} onClick={() => run(async () => { onData(await api('PUT', 'admin/services/ai', { on, key: key || null, daily })); setKey(''); say(t('রাখা হয়েছে।', 'Saved.')); })}>{t('রাখুন', 'Save')}</Btn></div>
        {now.ai.uses > 0 && <p className="soft small">{t(`গত ৩০ দিনে ${digits(now.ai.uses)} বার ব্যবহার, ${digits(now.ai.tokens_in + now.ai.tokens_out)} টোকেন।`, `${now.ai.uses} uses and ${now.ai.tokens_in + now.ai.tokens_out} tokens in 30 days.`)}</p>}</section>
        <section className="panel pad stack"><div className="head"><h2 className="grow">{t('মোবাইল অ্যাপের push (Firebase)', 'Push to the mobile app (Firebase)')}</h2><span className={`tag ${now.push.app ? '' : 'warn'}`}>{now.push.app ? t('বসানো আছে', 'Set') : t('সেটআপ প্রয়োজন', 'Setup needed')}</span></div>
        <Field label={t('Service account-এর JSON', 'JSON of the service account')} hint={t('Firebase Console > Project settings > Service accounts > Generate new private key', 'Firebase Console > Project settings > Service accounts > Generate new private key')}><textarea className="input" value={account} onChange={(e) => setAccount(e.target.value)} /></Field>
        <div className="row"><span className="grow" />{now.push.app && <Btn busy={busy} onClick={() => firebase(null)}>{t('সরিয়ে দিন', 'Remove')}</Btn>}<Btn look="main" busy={busy} disabled={!account.trim()} onClick={() => firebase(account)}>{t('রাখুন', 'Save')}</Btn></div></section></>;
}
