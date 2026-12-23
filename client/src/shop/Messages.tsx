import { PaperPlaneTilt } from '@phosphor-icons/react';
import { useState } from 'react';
import { digits, when } from '../domain/format';
import { t } from '../lib/i18n';
import { api, can, get } from '../lib/store';
import { Box, Btn, Empty, Field, Loaded, NumberBox, Pick, say, useBusy, useLoad } from '../ui/kit';

/** The automatic channels. This page and these buttons exist only for a shop that the server says may use one (`me.messages`). */
interface Rule { kind: 'receipt' | 'due' | 'statement' | 'summary'; channel: string | null; hour: number; day: number; every: number; text: string }
interface Data { channels: { key: string; quota: number; used: number }[]; rules: Rule[]; log: { id: number; kind: string; channel: string; to: string; name: string | null; parts: number; state: string; at: string }[] }
const channelName = (c: string) => ({ whatsapp: 'WhatsApp', whatsapp_auto: 'WhatsApp', sms: 'SMS', email: t('ইমেইল', 'E-mail') })[c] ?? c;
const kindOf = (k: string) => ({ receipt: t('রসিদ', 'Receipt'), due: t('বাকির তাগাদা', 'Due reminder'), statement: t('মাসের বিল', 'Monthly bill'), offer: t('অফার', 'Offer'), summary: t('রাতের সামারি', 'Nightly summary') })[k] ?? k;
const hourOf = (h: number) => (h < 12 ? t(`সকাল ${digits(h)}টা`, `${h} AM`) : h < 15 ? t(`দুপুর ${digits(h === 12 ? 12 : h - 12)}টা`, `${h === 12 ? 12 : h - 12} PM`) : h < 18 ? t(`বিকাল ${digits(h - 12)}টা`, `${h - 12} PM`) : t(`সন্ধ্যা ${digits(h - 12)}টা`, `${h - 12} PM`));

export function Messages() {
    const of = useLoad(() => api<Data>('GET', 'messages'), []);
    const [offer, setOffer] = useState(false);
    return <div className="sheet-page slim"><div className="head"><h1 className="grow">{t('মেসেজ', 'Messages')}</h1><Btn look="main" onClick={() => setOffer(true)}><PaperPlaneTilt size={20} />{t('অফারের মেসেজ পাঠান', 'Send an offer')}</Btn></div>
        <Loaded of={of}>{(d) => <><div className="panel pad settle">{d.channels.map((c) => <div key={c.key}><span>{channelName(c.key)} {t('এই মাসে', 'this month')}</span><b className={c.used >= c.quota ? 'red' : ''}>{digits(c.used)} / {digits(c.quota)}</b></div>)}</div>
            {can('settings') && <Rules key={d.rules.map((r) => r.channel).join()} data={d} onDone={of.setData} />}
            <section className="panel scroll"><header><h2>{t('যা গেছে', 'Sent')}</h2></header>{d.log.length ? <table className="list"><tbody>{d.log.map((m) => <tr key={m.id}><td><b>{m.name ?? m.to}</b><div className="soft small">{kindOf(m.kind)} · {channelName(m.channel)} · {when(m.at)}</div></td><td className="num"><span className={`tag ${m.state === 'sent' ? '' : m.state === 'queued' ? 'warn' : 'bad'}`}>{({ sent: t('গেছে', 'Sent'), queued: t('যাচ্ছে', 'Waiting'), failed: t('যায়নি', 'Failed'), over: t('কোটা শেষ', 'No quota left') } as Record<string, string>)[m.state] ?? t('থামানো', 'Stopped')}</span></td></tr>)}</tbody></table> : <Empty title={t('এখনো কোনো মেসেজ যায়নি', 'Nothing sent yet')} />}</section></>}</Loaded>
        {offer && <OfferBox channels={of.data?.channels.map((c) => c.key) ?? []} onClose={() => { setOffer(false); of.again(); }} />}</div>;
}

function Rules({ data, onDone }: { data: Data; onDone: (d: Data) => void }) {
    const [rules, setRules] = useState(data.rules);
    const [busy, run] = useBusy();
    const put = (kind: string, c: Partial<Rule>) => setRules(rules.map((r) => (r.kind === kind ? { ...r, ...c } : r)));
    return <section className="panel"><header><h2>{t('নিজে থেকে কী যাবে', 'What goes by itself')}</h2></header>{rules.map((r) => <div className="measure" key={r.kind}>
        <div className="row wrap"><b className="grow">{kindOf(r.kind)}</b><Pick value={r.channel ?? ''} onValue={(c) => put(r.kind, { channel: c || null })} options={[['', t('যাবে না', 'Off')], ...data.channels.map((c) => [c.key, channelName(c.key)] as [string, string])]} /></div>
        {r.channel && <><p className="soft small" style={{ whiteSpace: 'pre-line' }}>{r.text}</p><div className="row wrap">{r.kind === 'due' && <Field label={t('কত দিন পরপর', 'Every how many days')}><NumberBox places={0} value={r.every} onValue={(v) => put(r.kind, { every: Math.min(60, Math.max(1, v ?? 1)) })} /></Field>}{r.kind === 'statement' && <Field label={t('মাসের কত তারিখে', 'Day of the month')}><NumberBox places={0} value={r.day} onValue={(v) => put(r.kind, { day: Math.min(28, Math.max(1, v ?? 1)) })} /></Field>}
            {(r.kind === 'due' || r.kind === 'statement') && <Field label={t('কখন', 'When')}><select className="input" value={r.hour} onChange={(e) => put(r.kind, { hour: +e.target.value })}>{Array.from({ length: 12 }, (_, i) => i + 9).map((h) => <option key={h} value={h}>{hourOf(h)}</option>)}</select></Field>}</div></>}</div>)}
        <div style={{ padding: 12 }}><Btn look="main" full busy={busy} onClick={() => run(async () => { onDone(await api('PUT', 'messages/rules', { rules: rules.map(({ text: _, ...r }) => r) })); say(t('রাখা হয়েছে।', 'Saved.')); })}>{t('রাখুন', 'Save')}</Btn></div></section>;
}

function OfferBox({ channels, onClose }: { channels: string[]; onClose: () => void }) {
    const [text, setText] = useState('');
    const [channel, setChannel] = useState(channels[0]);
    const [uuid] = useState(() => crypto.randomUUID());
    const [busy, run] = useBusy();
    return <Box title={t('অফারের মেসেজ', 'Message about an offer')} onClose={onClose} foot={<Btn look="main" big busy={busy} disabled={text.trim().length < 5} onClick={() => run(async () => { const r = await api<{ queued: number }>('POST', 'messages', { uuid, channel, kind: 'offer', text: text.trim() }); say(t(`${digits(r.queued)} জনের কাছে যাচ্ছে।`, `On its way to ${r.queued} people.`)); onClose(); })}>{t('সবাইকে পাঠান', 'Send to everybody')}</Btn>}>
        {channels.length > 1 && <Pick value={channel} onValue={setChannel} options={channels.map((c) => [c, channelName(c)])} />}
        <Field label={t('কী লিখবেন', 'Text')} hint={`${digits(text.length)} / ${digits(300)}`}><textarea className="input" autoFocus maxLength={300} value={text} onChange={(e) => setText(e.target.value)} /></Field>
        <p className="soft small">{t('যারা মেসেজ চান না তাদের কাছে যাবে না। প্রতিজনের জন্য কোটা থেকে কাটা যাবে।', 'It does not go to people who do not want messages. Each one counts against your quota.')}</p></Box>;
}

/** Sends one bill, reminder or month through a channel, from the page where it is on the screen. */
export function SendAuto({ kind, sale_id, customer_id, month }: { kind: 'receipt' | 'due' | 'statement'; sale_id?: number; customer_id?: number; month?: string }) {
    const open = get().me!.messages ?? [];
    const [busy, run] = useBusy();
    const [uuid, setUuid] = useState(() => crypto.randomUUID());
    return <>{open.map((channel) => <Btn key={channel} busy={busy} onClick={() => run(async () => { await api('POST', 'messages', { uuid, channel, kind, sale_id, customer_id, month }); setUuid(crypto.randomUUID()); say(t('মেসেজ যাচ্ছে।', 'The message is on its way.')); })}><PaperPlaneTilt size={20} />{t(`${channelName(channel)} পাঠান`, `Send by ${channelName(channel)}`)}</Btn>)}</>;
}
