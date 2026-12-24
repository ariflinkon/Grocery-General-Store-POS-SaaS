import { DownloadSimple } from '@phosphor-icons/react';
import { useState } from 'react';
import { dateOf, digits, taka, todayYmd, when } from '../domain/format';
import { t } from '../lib/i18n';
import { type Cell, saveTable } from '../lib/xlsx';
import { Box, Btn, DateBox, Empty, Field, Loaded, Money, Pick, say, Text, useBusy, useLoad } from '../ui/kit';
import { channelName } from './Channels';
import { api } from './session';

interface Provider { channel: string; driver: string | null; price_k: number; tested_at: string | null; last_error: string | null; drivers: { key: string; fields: { name: string; secret: boolean; required: boolean; value: string | number | null; saved: boolean }[] }[] }
interface Data { providers: Provider[]; texts: { kind: string; text: string; vars: string[]; sms_parts: number }[] }

const kindName = (k: string) => (({ receipt: t('রসিদ', 'Receipt'), due: t('বাকির তাগাদা', 'Due reminder'), statement: t('মাসিক বিল', 'Monthly bill'), offer: t('অফার', 'Offer'), summary: t('রাতের সামারি', 'Nightly summary'), link: t('বাকির লিংক', 'Due link'), order: t('সাপ্লায়ারের অর্ডার', 'Supplier order'), halkhata: t('হালখাতার দাওয়াত', 'Halkhata') }) as Record<string, string>)[k] ?? k;
const driverName = (d: string) => (({ whatsapp_cloud: 'WhatsApp Business Cloud API (Meta)', http_sms: t('SMS গেটওয়ে (HTTP)', 'SMS gateway (HTTP)'), smtp: 'SMTP', test: t('পরীক্ষার গেটওয়ে, কিছু পাঠায় না', 'Test gateway, sends nothing') }) as Record<string, string>)[d] ?? d;
const FIELD = (): Record<string, [string, string?]> => ({
    version: [t('API সংস্করণ', 'API version'), 'v24.0'], phone_number_id: ['Phone number ID', t('Meta Business-এর WhatsApp > API Setup পাতায় আছে', 'On WhatsApp > API Setup of Meta Business')], token: [t('স্থায়ী access token', 'Permanent access token')], language: [t('টেমপ্লেটের ভাষা', 'Language of the templates'), 'bn'],
    url: [t('গেটওয়ের ঠিকানা', 'Address of the gateway'), 'https://'], method: [t('পাঠানোর ধরন', 'Method'), 'GET, POST, JSON'], to_field: [t('নম্বরের ঘরের নাম', 'Name of the number field'), t('গেটওয়ের কাগজে লেখা থাকে, যেমন number', 'From the gateway’s manual, for example number')], text_field: [t('মেসেজের ঘরের নাম', 'Name of the text field'), t('যেমন message', 'For example message')],
    extra: [t('API key ও অন্য ঘর', 'API key and other fields'), t('প্রতি লাইনে একটি: api_key=…', 'One on each line: api_key=…')], success: [t('সফল হলে উত্তরে যা থাকে', 'Text of a good answer'), t('যেমন "response_code":202', 'For example "response_code":202')],
    host: [t('SMTP সার্ভার', 'SMTP server')], port: ['Port', '465, 587'], username: [t('ইউজারনেম', 'User name')], password: [t('পাসওয়ার্ড', 'Password')], from: [t('প্রেরকের ইমেইল', 'Sender address')],
});
const fieldName = (f: string): [string, string?] => (f.startsWith('template_') ? [`${t('টেমপ্লেট', 'Template')}: ${kindName(f.slice(9))}`] : FIELD()[f] ?? [f]);

/** The official services behind the automatic channels, and what the messages say. */
export function Messaging() {
    const of = useLoad(() => api<Data>('GET', 'admin/messaging'), []);
    const [open, setOpen] = useState<Provider | null>(null);
    const [text, setText] = useState<Data['texts'][number] | null>(null);
    return <div className="sheet-page"><h1>{t('মেসেজের সার্ভিস', 'Message services')}</h1><p className="soft">{t('এখানে অফিসিয়াল সার্ভিস বসিয়ে একটি টেস্ট মেসেজ সফল হলে চ্যানেল কন্ট্রোলে সুইচ আসবে। দোকানের মেসেজ আমাদের নিজস্ব নম্বর বা SIM দিয়ে যায় না।', 'Set up an official service and send a test. Then its switch appears in Channel control. Messages of shops never go through our own number or SIM.')}</p>
        <Loaded of={of}>{(d) => <><div className="panel"><table className="list"><tbody>{d.providers.map((p) => <tr key={p.channel} className="tap" onClick={() => setOpen(p)}><td><b>{channelName(p.channel)}</b><div className="soft small">{p.driver ? driverName(p.driver) : t('কোনো সার্ভিস বসানো হয়নি', 'No service yet')}{p.price_k > 0 && ` · ${t('প্রতিটি', 'each')} ${taka(p.price_k / 1000)}`}</div>{p.last_error && <div className="red small">{p.last_error}</div>}</td><td className="num"><span className={`tag ${p.tested_at ? '' : 'warn'}`}>{p.tested_at ? t(`টেস্ট সফল, ${when(p.tested_at)}`, `Tested ${when(p.tested_at)}`) : p.driver ? t('টেস্ট বাকি', 'Not tested') : t('সেটআপ প্রয়োজন', 'Setup needed')}</span></td></tr>)}</tbody></table></div>
            <section className="panel"><header><h2>{t('মেসেজের লেখা', 'Wording')}</h2></header><table className="list"><tbody>{d.texts.map((x) => <tr key={x.kind} className="tap" onClick={() => setText(x)}><td style={{ width: 150 }}><b>{kindName(x.kind)}</b></td><td style={{ whiteSpace: 'pre-line' }}>{x.text}</td><td className="num soft">{t(`${digits(x.sms_parts)} SMS`, `${x.sms_parts} SMS`)}</td></tr>)}</tbody></table></section>
            {open && <Setup provider={d.providers.find((p) => p.channel === open.channel)!} onClose={() => setOpen(null)} onData={of.setData} />}
            {text && <Wording text={text} onClose={() => setText(null)} onDone={(n) => { of.setData(n); setText(null); }} />}</>}</Loaded></div>;
}

function Setup({ provider: p, onClose, onData }: { provider: Provider; onClose: () => void; onData: (d: Data) => void }) {
    const [driver, setDriver] = useState(p.driver ?? p.drivers[0].key);
    const fields = p.drivers.find((d) => d.key === driver)!.fields;
    const [v, set] = useState<Record<string, string>>(() => Object.fromEntries(p.drivers.flatMap((d) => d.fields.map((f) => [f.name, f.value === null ? '' : String(f.value)]))));
    const [price, setPrice] = useState<number | null>(p.price_k ? Math.round(p.price_k / 1000) : null);
    const [to, setTo] = useState('');
    const [busy, run] = useBusy();
    const missing = fields.some((f) => f.required && !v[f.name] && !(f.secret && f.saved));
    return <Box wide title={channelName(p.channel)} onClose={onClose} foot={<>{p.driver && <Btn look="bad" busy={busy} onClick={() => run(async () => { onData(await api('DELETE', `admin/messaging/${p.channel}`)); onClose(); })}>{t('সরিয়ে দিন', 'Remove')}</Btn>}<Btn look="main" busy={busy} disabled={missing} onClick={() => run(async () => { onData(await api('PUT', `admin/messaging/${p.channel}`, { driver, config: Object.fromEntries(fields.filter((f) => v[f.name]).map((f) => [f.name, v[f.name]])), price_k: (price ?? 0) * 1000 })); say(t('রাখা হয়েছে। এখন টেস্ট করুন।', 'Saved. Now send a test.')); })}>{t('রাখুন', 'Save')}</Btn></>}>
        {p.drivers.length > 1 && <Pick value={driver} onValue={setDriver} options={p.drivers.map((d) => [d.key, driverName(d.key)])} />}
        <div className="grid2">{fields.map((f) => { const [name, hint] = fieldName(f.name); return <Field key={f.name} label={name + (f.required ? '' : ` (${t('ঐচ্ছিক', 'optional')})`)} hint={f.secret && f.saved ? t('রাখা আছে। না বদলালে খালি রাখুন।', 'Saved. Leave empty to keep it.') : hint}>{f.name === 'extra' ? <textarea className="input" value={v[f.name]} onChange={(e) => set({ ...v, [f.name]: e.target.value })} /> : <Text type={f.secret ? 'password' : 'text'} autoComplete="off" value={v[f.name]} onValue={(x) => set({ ...v, [f.name]: x })} />}</Field>; })}
            <Field label={p.channel === 'sms' ? t('প্রতি SMS অংশের খরচ', 'Cost of one SMS part') : t('প্রতি মেসেজের খরচ', 'Cost of one message')} hint={t('রিপোর্টের আনুমানিক খরচের জন্য', 'For the estimated cost in the report')}><Money value={price} onValue={setPrice} /></Field></div>
        {p.driver && <div className="row" style={{ alignItems: 'end' }}><div className="grow"><Field label={p.channel === 'email' ? t('কোন ইমেইলে টেস্ট যাবে', 'Send a test to this address') : t('কোন মোবাইলে টেস্ট যাবে', 'Send a test to this mobile')}><Text value={to} onValue={setTo} inputMode={p.channel === 'email' ? 'email' : 'tel'} /></Field></div><Btn busy={busy} disabled={!to.trim()} onClick={() => run(async () => { onData(await api('POST', `admin/messaging/${p.channel}/test`, { to: to.trim() }, 40)); say(t('টেস্ট মেসেজ গেছে।', 'The test was sent.')); })}>{t('টেস্ট পাঠান', 'Send a test')}</Btn></div>}
        {p.last_error && <p className="note bad">{p.last_error}</p>}</Box>;
}

function Wording({ text: x, onClose, onDone }: { text: Data['texts'][number]; onClose: () => void; onDone: (d: Data) => void }) {
    const [v, set] = useState(x.text);
    const [busy, run] = useBusy();
    const put = (text: string | null) => run(async () => onDone(await api('PUT', 'admin/messaging/text', { kind: x.kind, text })));
    return <Box title={kindName(x.kind)} onClose={onClose} foot={<><Btn busy={busy} onClick={() => put(null)}>{t('শুরুর লেখায় ফেরত', 'Back to the first wording')}</Btn><Btn look="main" busy={busy} disabled={!v.trim()} onClick={() => put(v)}>{t('রাখুন', 'Save')}</Btn></>}><Field label={t('লেখা', 'Text')} hint={t('বন্ধনীর ঘরগুলোয় আসল তথ্য বসবে', 'The words in braces are filled in')}><textarea className="input" style={{ minHeight: 130 }} maxLength={600} value={v} onChange={(e) => set(e.target.value)} /></Field><div className="chips">{x.vars.map((k) => <button type="button" key={k} onClick={() => set(`${v} {${k}}`)}>{`{${k}}`}</button>)}</div></Box>;
}

// ------------------------------------------------------------------ the usage report

interface Row { day: string; product: string; shop: string; plan: string; channel: string; sent: number; parts: number; failed: number; stopped: number; cost_k: number }
interface Report { rows: Row[]; internal: { purpose: string; channel: string; sent: number; failed: number }[]; shares: { shop: string; kind: string; n: number }[]; month_cost: number; limit: number | null }
type By = 'shop' | 'plan' | 'channel' | 'product' | 'day';

export function Usage() {
    const [from, setFrom] = useState(todayYmd(-29));
    const [to, setTo] = useState(todayYmd());
    const [by, setBy] = useState<By>('shop');
    const of = useLoad(() => api<Report>('GET', `admin/messaging/usage?from=${from}&to=${to}`), [from, to]);
    const [limit, setLimit] = useState<number | null | undefined>(undefined);
    const [busy, run] = useBusy();
    const names: [By, string][] = [['shop', t('দোকান', 'Shop')], ['plan', t('প্যাকেজ', 'Package')], ['channel', t('চ্যানেল', 'Channel')], ['product', t('প্রোডাক্ট', 'Product')], ['day', t('তারিখ', 'Date')]];
    const show = (r: Row, k: By) => (k === 'channel' ? channelName(r.channel) : k === 'day' ? dateOf(r.day) : r[k] || '—');
    return <div className="sheet-page"><div className="head"><h1 className="grow">{t('মেসেজের হিসাব', 'Message usage')}</h1><div className="row"><DateBox value={from} max={to} label={t('শুরু', 'From')} onValue={(d) => d && setFrom(d)} /><DateBox value={to} min={from} max={todayYmd()} label={t('শেষ', 'To')} onValue={(d) => d && setTo(d)} /></div></div>
        <Loaded of={of}>{(d) => {
            const sums = new Map<string, Omit<Row, By>>();
            for (const r of d.rows) { const k = show(r, by); const s = sums.get(k) ?? { sent: 0, parts: 0, failed: 0, stopped: 0, cost_k: 0 }; sums.set(k, { sent: s.sent + r.sent, parts: s.parts + r.parts, failed: s.failed + r.failed, stopped: s.stopped + r.stopped, cost_k: s.cost_k + r.cost_k }); }
            const all = d.rows.reduce((a, r) => a + r.cost_k, 0);
            const save = () => saveTable(`${t('মেসেজের হিসাব', 'Messages')} ${from} ${to}`, [[...names.map(([, n]) => n), t('গেছে', 'Sent'), t('SMS অংশ', 'Parts'), t('যায়নি', 'Failed'), t('থামানো', 'Stopped'), t('আনুমানিক খরচ', 'Estimated cost')], ...d.rows.map((r): Cell[] => [...names.map(([k]) => (k === 'day' ? r.day : show(r, k))), r.sent, r.parts, r.failed, r.stopped, r.cost_k / 100000])]);
            return <><div className="panel pad row wrap" style={{ alignItems: 'end' }}><div className="grow" style={{ minWidth: 220 }}><span className="soft">{t('এই মাসের আনুমানিক খরচ', 'Estimated cost this month')}</span><div style={{ fontSize: 30, fontWeight: 700 }} className={d.limit !== null && d.month_cost > d.limit ? 'red' : ''}>{taka(d.month_cost)}</div></div><Field label={t('এর বেশি হলে আমাকে জানাবে', 'Tell me when it passes')}><Money value={limit === undefined ? d.limit : limit} onValue={setLimit} /></Field><Btn busy={busy} disabled={limit === undefined} onClick={() => run(async () => { const r = await api<{ limit: number | null; month_cost: number }>('PUT', 'admin/messaging/limit', { limit: limit || null }); of.setData({ ...d, ...r }); setLimit(undefined); say(t('রাখা হয়েছে।', 'Saved.')); })}>{t('রাখুন', 'Save')}</Btn></div>
                <div className="row wrap"><Pick value={by} onValue={setBy} options={names} /><span className="grow" />{d.rows.length > 0 && <Btn onClick={save}><DownloadSimple size={20} />Excel</Btn>}</div>
                {d.rows.length ? <div className="panel scroll"><table className="list"><thead><tr><th>{names.find(([k]) => k === by)![1]}</th><th className="num">{t('গেছে', 'Sent')}</th><th className="num">{t('SMS অংশ', 'Parts')}</th><th className="num">{t('যায়নি', 'Failed')}</th><th className="num">{t('থামানো', 'Stopped')}</th><th className="num">{t('আনুমানিক খরচ', 'Estimated cost')}</th></tr></thead><tbody>{[...sums].sort((a, b) => (by === 'day' ? 0 : b[1].sent - a[1].sent)).map(([k, s]) => <tr key={k}><td><b>{k}</b></td><td className="num">{digits(s.sent)}</td><td className="num">{digits(s.parts)}</td><td className={`num ${s.failed ? 'red' : ''}`}>{digits(s.failed)}</td><td className="num">{digits(s.stopped)}</td><td className="num money">{taka(Math.round(s.cost_k / 1000))}</td></tr>)}</tbody><tfoot><tr><td>{t('মোট', 'Total')}</td><td className="num">{digits(d.rows.reduce((a, r) => a + r.sent, 0))}</td><td className="num">{digits(d.rows.reduce((a, r) => a + r.parts, 0))}</td><td className="num">{digits(d.rows.reduce((a, r) => a + r.failed, 0))}</td><td className="num">{digits(d.rows.reduce((a, r) => a + r.stopped, 0))}</td><td className="num">{taka(Math.round(all / 1000))}</td></tr></tfoot></table></div>
                    : <Empty title={t('এই সময়ে কোনো অটো মেসেজ যায়নি', 'No automatic messages in this time')} />}
                <section className="panel"><header><h2>{t('আমাদের নিজস্ব মেসেজ', 'Our own messages')}</h2></header>{d.internal.length ? <table className="list"><tbody>{d.internal.map((i) => <tr key={i.purpose + i.channel}><td><b>{({ otp: t('লগইন কোড', 'Sign-in codes'), subscription: t('সাবস্ক্রিপশন', 'Subscription'), support: t('সাপোর্ট', 'Support') } as Record<string, string>)[i.purpose] ?? i.purpose}</b> · {channelName(i.channel)}</td><td className="num">{digits(i.sent)}</td><td className={`num ${i.failed ? 'red' : 'soft'}`}>{t(`${digits(i.failed)}টি যায়নি`, `${i.failed} failed`)}</td></tr>)}</tbody></table> : <p className="soft" style={{ padding: 16 }}>{t('এই সময়ে কিছু যায়নি।', 'Nothing in this time.')}</p>}</section>
                <section className="panel"><header><h2>{t('শেয়ার বাটন কতবার চাপা হয়েছে', 'Presses of the share button')}</h2></header>{d.shares.length ? <table className="list"><tbody>{d.shares.map((s) => <tr key={s.shop + s.kind}><td><b>{s.shop}</b></td><td>{kindName(s.kind)}</td><td className="num">{digits(s.n)}</td></tr>)}</tbody></table> : <p className="soft" style={{ padding: 16 }}>{t('এই সময়ে কেউ চাপেননি।', 'Nobody pressed it.')}</p>}<p className="soft small" style={{ padding: '0 16px 12px' }}>{t('চাপার পর মেসেজ সত্যিই পাঠানো হয়েছে কিনা জানা যায় না।', 'Whether the message was really sent cannot be known.')}</p></section></>; }}</Loaded></div>;
}
