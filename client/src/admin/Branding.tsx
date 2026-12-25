import { useEffect, useMemo, useRef, useState } from 'react';
import tokens from '@shared/design-tokens.json';
import { digits, when } from '../domain/format';
import { type Brand, contrast, lettersOn, loadBrand, paint } from '../lib/brand';
import { t } from '../lib/i18n';
import { Btn, Field, Loaded, say, Text, useBusy, useLoad } from '../ui/kit';
import { api } from './session';

type Look = Pick<Brand, 'version' | 'name_bn' | 'name_en' | 'logo_light' | 'logo_dark' | 'icon' | 'primary' | 'accent'>;
interface Data { current: Look; history: (Look & { at: string; reverted_from: number | null })[] }
type Pictures = 'logo_light' | 'logo_dark' | 'icon';

export function Branding() {
    const of = useLoad(() => api<Data>('GET', 'admin/branding'), []);
    return <div className="sheet-page"><h1>{t('ব্র্যান্ডিং', 'Branding')}</h1><p className="soft">{t('এখানে বদলালে ওয়েবসাইট, লগইন, দোকানের স্ক্রিন, ইমেইল ও মোবাইল অ্যাপের ভেতরে সাথে সাথে বদলাবে। দোকানের রসিদের লোগো আলাদা, সেটি বদলায় না।', 'A change shows at once on the website, the sign-in, the shop screens, e-mails and inside the phone apps. The logo a shop prints on receipts is its own and does not change.')}</p>
        <Loaded of={of}>{(d) => <Edit key={d.current.version} data={d} onSaved={(n) => { of.setData(n); void loadBrand(); }} />}</Loaded></div>;
}

const HEX = /^#[0-9A-Fa-f]{6}$/;

function Edit({ data, onSaved }: { data: Data; onSaved: (d: Data) => void }) {
    const now = data.current;
    const [v, set] = useState({ name_bn: now.name_bn, name_en: now.name_en, primary: now.primary, accent: now.accent });
    const [files, setFiles] = useState<Partial<Record<Pictures, File>>>({});
    const urls = useMemo(() => Object.fromEntries(Object.entries(files).map(([k, f]) => [k, URL.createObjectURL(f)])) as Partial<Record<Pictures, string>>, [files]);
    const [busy, run] = useBusy();
    const seen = HEX.test(v.primary) && contrast(v.primary, tokens.color.bg) >= 4.5;
    const same = HEX.test(v.primary) && HEX.test(v.accent) && contrast(v.primary, v.accent) < 2;
    const recoloured = v.primary.toUpperCase() !== now.primary || v.accent.toUpperCase() !== now.accent;
    const ok = HEX.test(v.primary) && HEX.test(v.accent) && (!recoloured || (seen && !same)) && v.name_bn.trim() && v.name_en.trim();
    const dirty = v.name_bn !== now.name_bn || v.name_en !== now.name_en || v.primary.toUpperCase() !== now.primary || v.accent.toUpperCase() !== now.accent || Object.keys(files).length > 0;
    const save = () => run(async () => {
        const f = new FormData();
        Object.entries(v).forEach(([k, x]) => f.append(k, x));
        Object.entries(files).forEach(([k, x]) => f.append(k, x));
        onSaved(await api<Data>('POST', 'admin/branding', f, 60));
        say(t('নতুন চেহারা চালু হয়েছে।', 'The new look is live.'));
    });
    const revert = (version: number) => run(async () => { onSaved(await api<Data>('POST', 'admin/branding/revert', { version })); say(t('আগের চেহারা ফিরেছে।', 'The earlier look is back.')); });
    // The row before the current one, or the look the product came with.
    const before = data.history[1]?.version ?? (data.history.length ? 0 : null);
    const pic = (k: Pictures) => urls[k] ?? now[k];
    const names: [Pictures, string, string, string][] = [['logo_light', t('লোগো, সাদা জায়গার জন্য', 'Logo for light backgrounds'), t('লগইন, ওয়েবসাইট ও ইমেইলে', 'Sign-in, website, e-mail'), ''], ['logo_dark', t('লোগো, রঙিন জায়গার জন্য', 'Logo for dark backgrounds'), t('অ্যাপের উপরের বারে', 'The bar of the app'), 'dark'], ['icon', t('আইকন', 'Icon'), t('ব্রাউজারের ট্যাব ও ফোনে। চৌকো ছবি।', 'Browser tab and phone. A square picture.'), '']];
    return <div className="brand-edit"><div className="stack" style={{ gap: 16 }}>
        <div className="panel pad stack"><Field label={t('নাম (বাংলা)', 'Name (Bangla)')}><Text value={v.name_bn} onValue={(name_bn) => set({ ...v, name_bn })} maxLength={120} /></Field><Field label={t('নাম (ইংরেজি)', 'Name (English)')}><Text value={v.name_en} onValue={(name_en) => set({ ...v, name_en })} maxLength={120} /></Field></div>
        <div className="panel pad stack"><h2>{t('ছবি', 'Pictures')}</h2><p className="soft small">{t('PNG বা SVG, সর্বোচ্চ ২ MB', 'PNG or SVG, up to 2 MB')}</p>{names.map(([k, name, hint, dark]) => <div className="upload" key={k}><span className={dark}><img src={pic(k)} alt="" /></span><div><b>{name}</b><div className="soft small">{hint}</div><label className="btn">{files[k] ? files[k]!.name.slice(0, 24) : t('বদলান', 'Change')}<input type="file" className="hide" accept="image/png,image/svg+xml" onChange={(e) => { const f = e.target.files?.[0]; if (f) setFiles({ ...files, [k]: f }); }} /></label></div></div>)}</div>
        <div className="panel pad stack"><h2>{t('রং', 'Colours')}</h2><Colour label={t('প্রধান রং', 'Main colour')} value={v.primary} onValue={(primary) => set({ ...v, primary })} /><Colour label={t('দ্বিতীয় রং', 'Accent')} value={v.accent} onValue={(accent) => set({ ...v, accent })} />
            {HEX.test(v.primary) && !seen && <p className="note">{t('প্রধান রংটি হালকা। সাদা জায়গায় এই রঙের লেখা পড়া যাবে না। আরও গাঢ় রং দিন।', 'The main colour is too light. Letters in it cannot be read on white. Choose a darker one.')}</p>}
            {same && <p className="note">{t('দুটি রং খুব কাছাকাছি, আলাদা বোঝা যাবে না। একটি বদলান।', 'The two colours are too close to tell apart. Change one.')}</p>}</div>
        <div className="row"><Btn look="main" big className="grow" busy={busy} disabled={!dirty || !ok} onClick={save}>{t('চালু করুন', 'Make it live')}</Btn>{before !== null && <Btn big busy={busy} onClick={() => void revert(before)}>{t('আগেরটায় ফেরত', 'Back to the previous')}</Btn>}</div>
        {data.history.length > 0 && <div className="panel"><header><h2>{t('আগের চেহারা', 'Earlier looks')}</h2></header><table className="list"><tbody>{[...data.history, null].map((h, i) => <tr key={h?.version ?? 0}><td>{h ? <><b>{h.name_bn}</b><div className="soft small">{when(h.at)}{h.reverted_from !== null && ` · ${t('ফেরত আনা', 'restored')}`}</div></> : <b>{t('শুরুর চেহারা', 'The original look')}</b>}</td><td>{h && <span className="row">{[h.primary, h.accent].map((c) => <i key={c} title={c} style={{ width: 22, height: 22, background: c, border: '1px solid var(--line-strong)' }} />)}</span>}</td><td className="num">{i === 0 ? <span className="tag">{t('এখন চলছে', 'Live now')}</span> : <Btn busy={busy} onClick={() => void revert(h?.version ?? 0)}>{t('এটি ফেরত আনুন', 'Restore')}</Btn>}</td></tr>)}</tbody></table></div>}
    </div><div className="stack"><h2>{t('দেখতে এমন হবে', 'Preview')}</h2><Preview v={ok ? v : now} pic={pic} /></div></div>;
}

function Colour({ label, value, onValue }: { label: string; value: string; onValue: (v: string) => void }) {
    return <Field label={label}><span className="colour"><input type="color" value={HEX.test(value) ? value : '#000000'} onChange={(e) => onValue(e.target.value.toUpperCase())} aria-label={label} /><Text value={value} className={HEX.test(value) ? '' : 'wrong'} onValue={onValue} maxLength={7} /></span></Field>;
}

function Preview({ v, pic }: { v: { name_bn: string; name_en: string; primary: string; accent: string }; pic: (k: Pictures) => string }) {
    const box = useRef<HTMLDivElement>(null);
    useEffect(() => { if (box.current) paint(v, box.current); }, [v.primary, v.accent]); // eslint-disable-line
    return <div ref={box} className="stack"><div className="preview"><div className="p-bar"><img src={pic('logo_dark')} alt="" /><b>{t('বিক্রি', 'Sell')}</b><span>{t('বাকির খাতা', 'Due book')}</span></div><div className="p-body"><div className="sum-big"><span>{t('মোট', 'Total')}</span><b>{t('৳', '৳') + digits('1,250')}</b></div><div className="row"><span className="btn" style={{ background: 'var(--primary)', color: 'var(--on-primary)', borderColor: 'var(--primary)', flex: 1 }}>{t('টাকা পেলাম', 'Received')}</span><span className="btn" style={{ background: 'var(--accent)', color: 'var(--on-accent)', borderColor: 'var(--accent)', flex: 1 }}>{t('বাকি রাখুন', 'Keep as due')}</span></div></div></div>
        <div className="preview"><div className="p-body"><img src={pic('logo_light')} alt="" /><p className="soft">{t('লগইন, ওয়েবসাইট ও ইমেইলের উপরে', 'Top of the sign-in, the website and e-mails')}</p></div></div>
        <div className="preview"><div className="p-body phone"><img src={pic('icon')} alt="" /><b>{v.name_bn}</b></div></div><p className="soft small">{t('লেখার রং নিজে থেকে সাদা বা কালো হয়, যেটি পড়া যায়: ', 'Letters turn white or dark by themselves: ')}{lettersOn(v.primary) === '#ffffff' ? t('এখন সাদা', 'now white') : t('এখন কালো', 'now dark')}</p></div>;
}
