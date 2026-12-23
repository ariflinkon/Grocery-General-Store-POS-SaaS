import { Plus } from '@phosphor-icons/react';
import { useState } from 'react';
import { digits, taka } from '../domain/format';
import { t } from '../lib/i18n';
import { Box, Btn, Check, Field, Loaded, Money, NumberBox, say, Text, useBusy, useLoad } from '../ui/kit';
import { channelName } from './Channels';
import { api } from './session';

interface Plan { id?: number; code: string; name_bn: string; name_en: string; sort: number; active: boolean; trial_days: number; price_month: number | null; price_half: number | null; price_year: number | null; limits: Record<string, number | null>; features: Record<string, boolean>; channels: Record<string, { allowed: boolean; quota: number }>; shops?: number }
interface Data { features: string[]; limits: string[]; channels: string[]; plans: Plan[] }
const featureName = (f: string) => (({ wholesale: t('পাইকারি দাম', 'Wholesale prices'), repacking: t('প্যাকেট করা', 'Repacking'), stock_audit: t('স্টক মেলানো', 'Stock count'), barcode_labels: t('বারকোড স্টিকার', 'Barcode stickers'), offers: t('অফার ও কম্বো', 'Offers and combos'), loyalty: t('পয়েন্ট ও মেম্বার', 'Points and members'), delivery: t('হোম ডেলিভারি', 'Home delivery'), staff_pay: t('হাজিরা ও বেতন', 'Attendance and pay'), branches: t('একাধিক শাখা', 'Several branches') }) as Record<string, string>)[f] ?? f;
const limitName = (l: string) => (({ users: t('কতজন ব্যবহার করবেন', 'People'), products: t('কত রকম মাল', 'Items'), branches: t('কয়টি শাখা', 'Branches') }) as Record<string, string>)[l] ?? l;

export function Plans() {
    const of = useLoad(() => api<Data>('GET', 'admin/plans'), []);
    const [open, setOpen] = useState<Plan | null>(null);
    return <div className="sheet-page"><Loaded of={of}>{(d) => <><div className="head"><h1 className="grow">{t('প্যাকেজ', 'Packages')}</h1><Btn look="main" onClick={() => setOpen({ code: '', name_bn: '', name_en: '', sort: (d.plans.at(-1)?.sort ?? 0) + 10, active: true, trial_days: 0, price_month: null, price_half: null, price_year: null, limits: Object.fromEntries(d.limits.map((l) => [l, null])), features: Object.fromEntries(d.features.map((f) => [f, false])), channels: Object.fromEntries(d.channels.map((c) => [c, { allowed: false, quota: 0 }])) })}><Plus size={20} />{t('নতুন প্যাকেজ', 'New package')}</Btn></div>
        <div className="panel scroll"><table className="list"><thead><tr><th>{t('প্যাকেজ', 'Package')}</th><th className="num">{t('মাসিক', 'Month')}</th><th className="num">{t('৬ মাস', '6 months')}</th><th className="num">{t('বার্ষিক', 'Year')}</th><th className="num">{t('ট্রায়াল', 'Trial')}</th><th className="num">{t('দোকান', 'Shops')}</th></tr></thead><tbody>{d.plans.map((p) => <tr key={p.id} className="tap" onClick={() => setOpen(p)}><td><b>{t(p.name_bn, p.name_en)}</b> {!p.active && <span className="tag bad">{t('বন্ধ', 'Off')}</span>}<div className="soft small">{p.code} · {d.features.filter((f) => p.features[f]).map(featureName).join(', ')}</div></td>{[p.price_month, p.price_half, p.price_year].map((x, i) => <td key={i} className="num">{x === null ? <span className="soft">{t('বসানো হয়নি', 'Not set')}</span> : taka(x)}</td>)}<td className="num">{p.trial_days ? t(`${digits(p.trial_days)} দিন`, `${p.trial_days} days`) : '—'}</td><td className="num">{digits(p.shops ?? 0)}</td></tr>)}</tbody></table></div>
        {d.plans.some((p) => p.active && p.price_month === null) && <p className="note">{t('দাম না বসানো প্যাকেজ ওয়েবসাইটের দামের তালিকায় দেখা যায় না।', 'A package without a price is not on the price list of the website.')}</p>}
        {open && <Edit plan={open} data={d} onClose={() => setOpen(null)} onDone={(n) => { of.setData(n); setOpen(null); }} />}</>}</Loaded></div>;
}

function Edit({ plan, data, onClose, onDone }: { plan: Plan; data: Data; onClose: () => void; onDone: (d: Data) => void }) {
    const [v, set] = useState(plan);
    const [busy, run] = useBusy();
    const save = () => run(async () => { const { id, shops: _, ...body } = v; onDone(await api<Data>(id ? 'PUT' : 'POST', 'admin/plans' + (id ? `/${id}` : ''), body)); say(t('রাখা হয়েছে।', 'Saved.')); });
    return <Box wide title={plan.id ? t(plan.name_bn, plan.name_en) : t('নতুন প্যাকেজ', 'New package')} onClose={onClose} foot={<Btn look="main" big busy={busy} disabled={!v.name_bn.trim() || !v.name_en.trim() || !/^[a-z0-9-]+$/.test(v.code)} onClick={save}>{t('রাখুন', 'Save')}</Btn>}>
        <div className="grid3"><Field label={t('নাম (বাংলা)', 'Name (Bangla)')}><Text value={v.name_bn} onValue={(name_bn) => set({ ...v, name_bn })} maxLength={80} /></Field><Field label={t('নাম (ইংরেজি)', 'Name (English)')}><Text value={v.name_en} onValue={(name_en) => set({ ...v, name_en })} maxLength={80} /></Field>
            <Field label={t('কোড', 'Code')} hint={plan.id ? t('পরে বদলানো যায় না', 'Cannot change') : 'a-z, 0-9'}><Text value={v.code} disabled={!!plan.id} onValue={(code) => set({ ...v, code: code.toLowerCase() })} maxLength={40} /></Field>
            <Field label={t('মাসিক দাম', 'Monthly price')}><Money value={v.price_month} onValue={(price_month) => set({ ...v, price_month })} /></Field><Field label={t('৬ মাসের দাম', '6-month price')}><Money value={v.price_half} onValue={(price_half) => set({ ...v, price_half })} /></Field><Field label={t('বার্ষিক দাম', 'Yearly price')}><Money value={v.price_year} onValue={(price_year) => set({ ...v, price_year })} /></Field>
            {data.limits.map((l) => <Field key={l} label={limitName(l)} hint={t('খালি মানে যত খুশি', 'Empty means no limit')}><NumberBox places={0} value={v.limits[l]} onValue={(n) => set({ ...v, limits: { ...v.limits, [l]: n || null } })} /></Field>)}
            <Field label={t('ফ্রি ট্রায়াল (দিন)', 'Free trial (days)')}><NumberBox places={0} value={v.trial_days} onValue={(n) => set({ ...v, trial_days: Math.min(n ?? 0, 90) })} /></Field></div>
        <div className="grid2"><div className="stack"><h2>{t('সুবিধা', 'Features')}</h2>{data.features.map((f) => <Check key={f} on={!!v.features[f]} onValue={(on) => set({ ...v, features: { ...v.features, [f]: on } })}>{featureName(f)}</Check>)}<Check on={v.active} onValue={(active) => set({ ...v, active })}>{t('এই প্যাকেজ চালু', 'This package is active')}</Check></div>
            <div className="stack"><h2>{t('অটো মেসেজ', 'Automatic messages')}</h2><p className="soft small">{t('টিক দিলেও চ্যানেল কন্ট্রোলে অন না হওয়া পর্যন্ত দোকান কিছুই দেখবে না।', 'Shops see nothing until the channel is on in Channel control.')}</p>{data.channels.map((c) => <div className="row" key={c}><div className="grow"><Check on={v.channels[c].allowed} onValue={(allowed) => set({ ...v, channels: { ...v.channels, [c]: { ...v.channels[c], allowed } } })}>{channelName(c)}</Check></div><div style={{ width: 150 }}><NumberBox places={0} unit={t('/মাস', '/month')} aria-label={channelName(c)} disabled={!v.channels[c].allowed} value={v.channels[c].quota} onValue={(q) => set({ ...v, channels: { ...v.channels, [c]: { ...v.channels[c], quota: q ?? 0 } } })} /></div></div>)}</div></div>
    </Box>;
}
