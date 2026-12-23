import { useState } from 'react';
import { digits, when } from '../domain/format';
import { t } from '../lib/i18n';
import { Loaded, say, useBusy, useLoad } from '../ui/kit';
import { api } from './session';

interface Data { channels: { key: string; ready: boolean }[]; master: Record<string, boolean>; products: { code: string; name_bn: string; name_en: string; on: Record<string, boolean> }[]; log: { id: number; by: string | null; product: string; channel: string; enabled: boolean; at: string }[]; shares: Record<string, number> }
export const channelName = (c: string) => (({ whatsapp_share: t('WhatsApp শেয়ার বাটন', 'WhatsApp share button'), whatsapp_auto: t('WhatsApp অটো', 'WhatsApp auto'), sms: 'SMS', email: 'Email' }) as Record<string, string>)[c] ?? c;

export function Channels() {
    const of = useLoad(() => api<Data>('GET', 'admin/channels'), []);
    const [busy, run] = useBusy();
    const [, again] = useState(0);
    const flip = (product: string, channel: string, enabled: boolean) => run(async () => { of.setData(await api<Data>('POST', 'admin/channels', { product, channel, enabled })); again((n) => n + 1); say(t('বদলেছে।', 'Changed.')); });
    return <div className="sheet-page"><h1>{t('চ্যানেল কন্ট্রোল', 'Channel control')}</h1>
        <p className="soft">{t('একটি চ্যানেল চলবে যদি মাস্টার সুইচ ও প্রোডাক্টের সুইচ দুটোই অন থাকে। অফ থাকলে দোকানের কোনো স্ক্রিনে এর চিহ্ন থাকে না, আর মেসেজও জমে থাকে না।', 'A channel works when both the master switch and the switch of the product are on. While it is off, no shop sees any sign of it and no message is kept for later.')}</p>
        <Loaded of={of}>{(d) => { const cell = (product: string, on: Record<string, boolean>, name: string) => d.channels.map((c) => <td key={c.key}>{c.ready ? <button type="button" className="switch" role="switch" aria-checked={on[c.key]} aria-label={`${name}: ${channelName(c.key)}`} disabled={busy} onClick={() => void flip(product, c.key, !on[c.key])} /> : <span className="need">{t('সেটআপ প্রয়োজন', 'Setup needed')}</span>}</td>);
            return <><div className="panel scroll"><table className="list grid-table"><thead><tr><th>{t('প্রোডাক্ট', 'Product')}</th>{d.channels.map((c) => <th key={c.key}>{channelName(c.key)}</th>)}</tr></thead><tbody><tr className="master"><td><b>{t('সব প্রোডাক্ট (মাস্টার)', 'All products (master)')}</b></td>{cell('*', d.master, 'master')}</tr>{d.products.map((p) => <tr key={p.code}><td><b>{t(p.name_bn, p.name_en)}</b><div className="soft small">{p.code}</div></td>{cell(p.code, p.on, p.code)}</tr>)}</tbody></table></div>
                {d.channels.some((c) => !c.ready) && <p className="note">{t('WhatsApp অটো, SMS ও Email অন করতে অফিসিয়াল সার্ভিস যুক্ত করে একটি টেস্ট মেসেজ সফল হতে হবে।', 'WhatsApp auto, SMS and e-mail need an official provider and a successful test message first.')}</p>}
                <section className="panel pad"><h2>{t('শেয়ার বাটন, গত ৩০ দিন', 'Share button, last 30 days')}</h2>{Object.keys(d.shares).length ? <div className="settle">{Object.entries(d.shares).map(([k, n]) => <div key={k}><span>{({ receipt: t('রসিদ', 'Receipts'), due: t('বাকির তাগাদা', 'Due reminders') } as Record<string, string>)[k] ?? k}</span><b>{t(`${digits(n)} বার চাপা হয়েছে`, `pressed ${n} times`)}</b></div>)}</div> : <p className="soft">{t('এখনো কেউ চাপেননি।', 'Nobody has pressed it yet.')}</p>}<p className="soft small">{t('বাটন চাপার পর মেসেজ সত্যিই পাঠানো হয়েছে কিনা জানা যায় না।', 'Whether the message was really sent cannot be known.')}</p></section>
                <section className="panel"><header><h2>{t('কে কখন বদলেছেন', 'Who changed what')}</h2></header>{d.log.length ? <table className="list"><tbody>{d.log.map((l) => <tr key={l.id}><td>{when(l.at)}</td><td>{l.by}</td><td>{l.product === '*' ? t('মাস্টার', 'Master') : l.product} · {channelName(l.channel)}</td><td className="num"><span className={`tag ${l.enabled ? '' : 'bad'}`}>{l.enabled ? t('অন', 'On') : t('অফ', 'Off')}</span></td></tr>)}</tbody></table> : <p className="soft" style={{ padding: 16 }}>{t('এখনো কিছু বদলানো হয়নি।', 'Nothing has been changed yet.')}</p>}</section></>; }}</Loaded></div>;
}
