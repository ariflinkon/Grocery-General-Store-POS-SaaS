import { Desktop, UserPlus } from '@phosphor-icons/react';
import { useState } from 'react';
import { dateOf, digits, plain, todayYmd, when } from '../domain/format';
import { SITE } from '../lib/api';
import { getLang, setLang, t } from '../lib/i18n';
import { choice, choose, connect, openDrawer, type Way, ways } from '../lib/printer';
import { connectScale, scaleReady, scaleSupported } from '../lib/scale';
import { api, can, get, keepMe, signOut, useApp } from '../lib/store';
import { sync } from '../lib/sync';
import type { Person, Receipt, ShopInfo } from '../lib/types';
import { Box, Btn, Check, DateBox, Field, Loaded, NumberBox, Pick, problem, say, Text, useBusy, useLoad } from '../ui/kit';
import { ReceiptBox } from './dialogs';
import { Tabs } from './parts';

const role = (r: Person['role']) => ({ owner: t('মালিক', 'Owner'), manager: t('ম্যানেজার', 'Manager'), cashier: t('ক্যাশিয়ার', 'Cashier') })[r];
const setShop = (shop: ShopInfo) => keepMe({ ...get().me!, shop });

export function Settings({ tab }: { tab?: string }) {
    const all = [['me', t('আমার', 'Me')], ...(can('settings') ? [['shop', t('দোকান', 'Shop')], ['receipt', t('রসিদ', 'Receipt')]] : []), ['machines', t('প্রিন্টার ও স্কেল', 'Printer & scale')], ...(can('settings') ? [['people', t('কর্মচারী', 'Staff')], ['devices', t('ডিভাইস', 'Devices')], ['lock', t('হিসাব বন্ধ', 'Lock accounts')], ['package', t('প্যাকেজ', 'Package')]] : [])] as [string, string][];
    const here = all.some(([k]) => k === tab) ? tab! : can('settings') ? 'shop' : 'me';
    const Part = { me: MePart, shop: ShopPart, receipt: ReceiptPart, machines: Machines, people: People, devices: Devices, lock: Lock, package: Package }[here]!;
    return <div className="sheet-page slim"><h1>{t('সেটিংস', 'Settings')}</h1><Tabs at="settings" here={here} all={all} /><Part /></div>;
}

function MePart() {
    const me = useApp((s) => s.me)!;
    const waiting = useApp((s) => s.sales.filter((x) => x.status !== 'stored').length);
    const [busy, run] = useBusy();
    const [sure, setSure] = useState(false);
    return <div className="panel pad stack"><div className="head"><div className="grow"><h2>{me.user.name}</h2><span className="soft">{role(me.user.role)}, {me.shop.name}</span></div><span className="soft">{t('এই ডিভাইস', 'This device')}: {me.device.code}</span></div>
        <Field label={t('ভাষা', 'Language')}><Pick value={getLang()} onValue={setLang} options={[['bn', 'বাংলা'], ['en', 'English']]} /></Field>
        <Btn look="bad" busy={busy} onClick={() => run(async () => { await sync(); if (get().sales.some((s) => s.status !== 'stored')) setSure(true); else await signOut(); })}>{t('বেরিয়ে যান', 'Sign out')}</Btn>
        {sure && <Box title={t('কিছু বিল এখনো জমা হয়নি', 'Some bills are not sent yet')} onClose={() => setSure(false)} foot={<><Btn onClick={() => setSure(false)}>{t('থাকি', 'Stay')}</Btn><Btn look="bad" onClick={() => void signOut()}>{t('তবু বেরিয়ে যান', 'Sign out anyway')}</Btn></>}><p>{t(`${digits(waiting)}টি বিল এই ডিভাইসে রাখা থাকবে। একই দোকানে আবার ঢুকলে নিজে থেকেই জমা হবে।`, `${waiting} bills stay on this device and are sent when somebody of this shop signs in again.`)}</p></Box>}</div>;
}

function ShopPart() {
    const shop = useApp((s) => s.me!.shop);
    const [v, set] = useState({ name: shop.name, phone: shop.phone?.replace(/^880/, '0') ?? '', address: shop.address ?? '', round_to: shop.settings.round_to, scale_prefix: shop.settings.scale_prefix, scale_value: shop.settings.scale_value });
    const [busy, run] = useBusy();
    const save = () => run(async () => { setShop((await api<{ shop: ShopInfo }>('PUT', 'settings', { name: v.name, phone: v.phone, address: v.address, settings: { round_to: v.round_to, scale_prefix: v.scale_prefix, scale_value: v.scale_value } })).shop); say(t('রাখা হয়েছে।', 'Saved.')); });
    return <><div className="panel pad stack">
        <Field label={t('দোকানের নাম', 'Name of the shop')}><Text value={v.name} onValue={(name) => set({ ...v, name })} maxLength={160} /></Field>
        <div className="grid2"><Field label={t('মোবাইল', 'Mobile')}><Text inputMode="tel" value={v.phone} onValue={(phone) => set({ ...v, phone })} maxLength={20} /></Field><Field label={t('ঠিকানা', 'Address')}><Text value={v.address} onValue={(address) => set({ ...v, address })} maxLength={190} /></Field></div>
        <Field label={t('মোট টাকা রাউন্ড হবে', 'Round the total to')}><Pick value={v.round_to} onValue={(round_to) => set({ ...v, round_to })} options={[[0, t('হবে না', 'No rounding')], [100, t('৳১', '৳1')], [500, t('৳৫', '৳5')]]} /></Field>
        <Field label={t('লেবেল ছাপা স্কেলের বারকোড', 'Barcodes of a label scale')} hint={t('স্কেলের বইয়ে লেখা থাকে। সাধারণত ২১ দিয়ে শুরু হয়।', 'See the manual of the scale. Most begin with 21.')}><div className="row"><Text style={{ width: 90 }} inputMode="numeric" value={v.scale_prefix} onValue={(scale_prefix) => set({ ...v, scale_prefix })} maxLength={2} aria-label={t('শুরুর দুই সংখ্যা', 'First two digits')} /><Pick value={v.scale_value} onValue={(scale_value) => set({ ...v, scale_value })} options={[['weight', t('ওজন লেখা থাকে', 'Holds the weight')], ['price', t('দাম লেখা থাকে', 'Holds the price')]]} /></div></Field>
        <Btn look="main" busy={busy} disabled={!v.name.trim()} onClick={save}>{t('রাখুন', 'Save')}</Btn></div>
        <Picture kind="logo" url={shop.logo} title={t('দোকানের লোগো', 'Logo of the shop')} hint={t('রসিদ ও বিলে এটিই ছাপা হবে। PNG বা JPG।', 'Printed on receipts and invoices. PNG or JPG.')} />
        <Picture kind="bangla_qr" url={shop.bangla_qr} title={t('Bangla QR', 'Bangla QR')} hint={t('ব্যাংক বা বিকাশ থেকে পাওয়া দোকানের QR-এর ছবি। টাকা নেওয়ার সময় কাস্টমারকে দেখানো হবে।', 'The picture of the QR you got from your bank or bKash. It is shown when you take the money.')} /></>;
}

function Picture({ kind, url, title, hint }: { kind: 'logo' | 'bangla_qr'; url: string | null; title: string; hint: string }) {
    const [busy, run] = useBusy();
    const send = (file: File) => run(async () => { const f = new FormData(); f.append('file', file); setShop((await api<{ shop: ShopInfo }>('POST', `settings/${kind}`, f, 60)).shop); });
    return <div className="panel pad row" style={{ gap: 16 }}>{url ? <img src={url} alt="" style={{ width: 96, height: 96, objectFit: 'contain', border: '1px solid var(--line)' }} /> : <span className="nopic">{t('নেই', 'None')}</span>}<div className="stack grow"><div><h2>{title}</h2><p className="soft small">{hint}</p></div>
        <div className="row wrap"><label className="btn">{busy ? t('যাচ্ছে…', 'Sending…') : t('ছবি বাছুন', 'Choose a picture')}<input type="file" accept="image/png,image/jpeg" className="hide" onChange={(e) => { const f = e.target.files?.[0]; if (f) void send(f); e.target.value = ''; }} /></label>{url && <Btn look="bare" onClick={() => run(async () => setShop((await api<{ shop: ShopInfo }>('DELETE', `settings/${kind}`)).shop))}>{t('সরিয়ে দিন', 'Remove')}</Btn>}</div></div></div>;
}

const sample = (s: ShopInfo): Receipt => ({ memo_no: 'A1-0001', sold_at: new Date().toISOString(), seller: null, customer: null, subtotal: 34800, discount: 800, rounding: 0, total: 34000, token: null, payments: [{ method: 'cash', amount: 34000, tendered: 50000 }], shop: s,
    items: [{ name_bn: 'মিনিকেট চাল', name_en: 'Miniket rice', unit_bn: 'কেজি', unit_en: 'kg', base: 'g', factor: 1000, qty: 2500, unit_price: 6800, discount: 0, total: 17000 }, { name_bn: 'সয়াবিন তেল ১ লিটার', name_en: 'Soybean oil 1 litre', unit_bn: 'পিস', unit_en: 'pc', base: 'pc', factor: 1, qty: 1, unit_price: 17800, discount: 0, total: 17800 }] });

function ReceiptPart() {
    const shop = useApp((s) => s.me!.shop);
    const [v, set] = useState({ receipt_width: shop.settings.receipt_width, receipt_lang: shop.settings.receipt_lang, receipt_footer: shop.settings.receipt_footer ?? '' });
    const [look, setLook] = useState(false);
    const [busy, run] = useBusy();
    const save = (then?: () => void) => run(async () => { setShop((await api<{ shop: ShopInfo }>('PUT', 'settings', { name: shop.name, phone: shop.phone, address: shop.address, settings: v })).shop); say(t('রাখা হয়েছে।', 'Saved.')); then?.(); });
    return <div className="panel pad stack"><Field label={t('কাগজের মাপ', 'Width of the paper')}><Pick value={v.receipt_width} onValue={(receipt_width) => set({ ...v, receipt_width })} options={[[58, t('৫৮ মিমি', '58 mm')], [80, t('৮০ মিমি', '80 mm')]]} /></Field>
        <Field label={t('রসিদের ভাষা', 'Language of the receipt')}><Pick value={v.receipt_lang} onValue={(receipt_lang) => set({ ...v, receipt_lang })} options={[['bn', 'বাংলা'], ['en', 'English']]} /></Field>
        <Field label={t('নিচের লেখা', 'Line at the bottom')} hint={t('খালি রাখলে “ধন্যবাদ, আবার আসবেন” ছাপা হবে', 'Empty prints “Thank you, come again”')}><Text value={v.receipt_footer} onValue={(receipt_footer) => set({ ...v, receipt_footer })} maxLength={160} /></Field>
        <div className="row"><Btn look="main" className="grow" busy={busy} onClick={() => void save()}>{t('রাখুন', 'Save')}</Btn><Btn className="grow" busy={busy} onClick={() => void save(() => setLook(true))}>{t('রেখে নমুনা দেখুন', 'Save and see a sample')}</Btn></div>
        {look && <ReceiptBox receipt={sample(shop)} note={t('নমুনা', 'SAMPLE')} onClose={() => setLook(false)} />}</div>;
}

function Machines() {
    const [c, setC] = useState(choice);
    const [baud, setBaud] = useState(9600);
    const [ready, setReady] = useState(scaleReady);
    const [busy, run] = useBusy();
    const put = (n: typeof c) => { choose(n); setC(n); };
    const names: Record<Way, string> = { browser: t('কম্পিউটারের প্রিন্টার', 'Printer of the computer'), usb: 'USB', serial: 'COM', bluetooth: 'Bluetooth' };
    const pick = (way: Way) => run(async () => {
        if (way === 'browser') return put({ ...c, way, name: null });
        const name = await connect(way, true).catch((e) => { if ((e as Error).name === 'NotFoundError') return null; throw new Error(t('প্রিন্টার যুক্ত হয়নি। চালু আছে কিনা এবং অন্য প্রোগ্রাম ব্যবহার করছে কিনা দেখুন।', 'The printer did not connect. Check that it is on and not used by another program.') + ` (${problem(e)})`); });
        if (name) { put({ ...c, way, name }); say(t(`${name} যুক্ত হয়েছে।`, `${name} is connected.`)); }
    });
    return <><p className="soft">{t('এগুলো শুধু এই ডিভাইসের জন্য।', 'These are for this device only.')}</p>
        <div className="panel pad stack"><h2>{t('রসিদ প্রিন্টার', 'Receipt printer')}</h2><Pick value={c.way} onValue={(w) => void pick(w)} options={ways().map((w) => [w, names[w]])} />
            <p>{c.way === 'browser' ? t('প্রিন্ট চাপলে কম্পিউটারের প্রিন্টের জানালা খুলবে।', 'Print opens the print window of the computer.') : <>{t('যুক্ত আছে:', 'Connected:')} <b>{c.name}</b></>}</p>
            <Check on={c.auto} onValue={(auto) => put({ ...c, auto })}>{t('বিল হলেই নিজে থেকে প্রিন্ট হবে', 'Print every bill by itself')}</Check>
            {c.way !== 'browser' && <><Check on={c.drawer} onValue={(drawer) => put({ ...c, drawer })}>{t('নগদ বিলে ক্যাশ ড্রয়ার খুলবে', 'Open the cash drawer for cash bills')}</Check>{c.drawer && <Btn busy={busy} onClick={() => run(openDrawer)}>{t('ড্রয়ার খুলে দেখুন', 'Try the drawer')}</Btn>}</>}</div>
        {scaleSupported() && <div className="panel pad stack"><h2>{t('ডিজিটাল স্কেল', 'Digital scale')}</h2><p className="soft">{ready ? t('যুক্ত আছে। মাপা মাল বাছলে ওজন নেওয়ার বাটন আসবে।', 'Connected. A button to take the weight appears for loose goods.') : t('COM বা USB তারে লাগানো স্কেল। প্রতিবার ব্রাউজার খুললে একবার যুক্ত করতে হয়।', 'A scale on a COM or USB cable. Connect it once each time the browser is opened.')}</p>
            {!ready && <div className="row"><select className="input" style={{ width: 130 }} value={baud} onChange={(e) => setBaud(+e.target.value)} aria-label="Baud rate">{[2400, 4800, 9600, 19200].map((b) => <option key={b}>{b}</option>)}</select><Btn busy={busy} onClick={() => run(async () => { try { await connectScale(baud); setReady(true); } catch (e) { if ((e as Error).name !== 'NotFoundError') throw e; } })}>{t('স্কেল যুক্ত করুন', 'Connect the scale')}</Btn></div>}</div>}</>;
}

interface Team { staff: Person[]; devices: { id: number; code: string; name: string | null; platform: string | null; last_seen_at: string | null; revoked: boolean; this: boolean }[] }

function People() {
    const of = useLoad(() => api<Team>('GET', 'staff'), []);
    const [open, setOpen] = useState<Person | 'new' | null>(null);
    return <><div className="head"><p className="soft grow">{t('ক্যাশিয়ার কেনা দাম ও লাভ দেখতে পান না।', 'Cashiers never see cost or profit.')}</p><Btn look="main" onClick={() => setOpen('new')}><UserPlus size={20} />{t('নতুন কর্মচারী', 'New person')}</Btn></div>
        <Loaded of={of}>{(d) => <div className="panel"><table className="list"><tbody>{d.staff.map((p) => <tr key={p.id} className="tap" onClick={() => setOpen(p)}><td><b>{p.name}</b>{!p.active && <span className="tag bad"> {t('বন্ধ', 'Off')}</span>}<div className="soft small">{p.phone ? digits(p.phone.replace(/^880/, '0')) : p.email}</div></td><td>{role(p.role)}</td><td className="num soft">{t('ছাড়', 'Discount')} {plain(p.discount_limit_bp, 2)}%</td></tr>)}</tbody></table></div>}</Loaded>
        {open && <PersonBox person={open === 'new' ? null : open} onClose={() => setOpen(null)} onDone={() => { setOpen(null); of.again(); }} />}</>;
}

function PersonBox({ person, onClose, onDone }: { person: Person | null; onClose: () => void; onDone: () => void }) {
    const [v, set] = useState({ name: person?.name ?? '', login: '', password: '', role: person?.role ?? ('cashier' as Person['role']), limit: person?.discount_limit_bp ?? 200, active: person?.active ?? true });
    const [busy, run] = useBusy();
    const save = () => run(async () => { await api(person ? 'PUT' : 'POST', person ? `staff/${person.id}` : 'staff', { name: v.name, login: v.login || null, password: v.password || null, role: v.role, discount_limit_bp: v.limit, active: v.active }); say(t('রাখা হয়েছে।', 'Saved.')); onDone(); });
    return <Box title={person ? person.name : t('নতুন কর্মচারী', 'New person')} onClose={onClose} foot={<Btn look="main" big busy={busy} disabled={!v.name.trim() || (!person && (!v.login || v.password.length < 6)) || (v.password !== '' && v.password.length < 6)} onClick={save}>{t('রাখুন', 'Save')}</Btn>}>
        <Field label={t('নাম', 'Name')}><Text value={v.name} onValue={(name) => set({ ...v, name })} maxLength={120} /></Field>
        <Field label={t('কাজ', 'Role')}><Pick value={v.role} onValue={(r) => set({ ...v, role: r })} options={(['cashier', 'manager', 'owner'] as const).map((r) => [r, role(r)])} /></Field>
        <p className="soft small">{{ cashier: t('বিক্রি, ফেরত, বাকি আদায় ও ক্যাশ গোনা। কেনা দাম ও লাভ দেখবেন না।', 'Selling, returns, dues and counting cash. No cost or profit.'), manager: t('সব কাজ, শুধু সেটিংস ও কর্মচারী বাদে।', 'Everything but settings and staff.'), owner: t('সবকিছু।', 'Everything.') }[v.role]}</p>
        <Field label={t('মোবাইল বা ইমেইল', 'Mobile or e-mail')} hint={person ? t('এখন: ', 'Now: ') + (person.phone ? digits(person.phone.replace(/^880/, '0')) : person.email) : t('এটি দিয়ে ঢুকবেন', 'Used to sign in')}><Text value={v.login} onValue={(login) => set({ ...v, login })} autoComplete="off" maxLength={190} /></Field>
        <Field label={person ? t('নতুন পাসওয়ার্ড', 'New password') : t('পাসওয়ার্ড', 'Password')} hint={person ? t('না বদলালে খালি রাখুন', 'Leave empty to keep it') : t('অন্তত ৬ অক্ষর', 'At least 6 characters')}><Text type="password" value={v.password} onValue={(password) => set({ ...v, password })} autoComplete="new-password" maxLength={100} /></Field>
        <Field label={t('নিজে সর্বোচ্চ কত ছাড় দিতে পারবেন', 'Largest discount without asking')}><NumberBox places={2} unit="%" value={v.limit} onValue={(l) => set({ ...v, limit: Math.min(l ?? 0, 10000) })} /></Field>
        {person && <Check on={v.active} onValue={(active) => set({ ...v, active })}>{t('ঢুকতে পারবেন', 'May sign in')}</Check>}
    </Box>;
}

function Devices() {
    const of = useLoad(() => api<Team>('GET', 'staff'), []);
    const [busy, run] = useBusy();
    return <><p className="soft">{t('ফোন হারালে বা কেউ কাজ ছাড়লে এখান থেকে ডিভাইস বন্ধ করুন।', 'Block a device here when a phone is lost or somebody leaves.')}</p>
        <Loaded of={of}>{(d) => <div className="panel"><table className="list"><tbody>{d.devices.map((x) => <tr key={x.id}><td><div className="row"><Desktop size={24} /><div><b>{x.code}</b> {x.name}{x.this && <span className="tag"> {t('এটি', 'This one')}</span>}<div className="soft small">{x.last_seen_at && when(x.last_seen_at)}</div></div></div></td><td className="num">{!x.this && <Btn look={x.revoked ? 'plain' : 'bad'} busy={busy} onClick={() => run(async () => of.setData(await api('PUT', `devices/${x.id}`, { revoked: !x.revoked })))}>{x.revoked ? t('আবার চালু করুন', 'Allow again') : t('বন্ধ করুন', 'Block')}</Btn>}</td></tr>)}</tbody></table></div>}</Loaded></>;
}

/** Once a month is checked, nobody can change it by mistake. */
function Lock() {
    const shop = useApp((s) => s.me!.shop);
    const last = new Date(Date.UTC(+todayYmd().slice(0, 4), +todayYmd().slice(5, 7) - 1, 0)).toISOString().slice(0, 10);
    const [day, setDay] = useState(shop.locked_until ?? last);
    const [busy, run] = useBusy();
    const put = (until: string | null) => run(async () => { setShop((await api<{ shop: ShopInfo }>('PUT', 'settings/lock', { until })).shop); say(t('রাখা হয়েছে।', 'Saved.')); });
    return <div className="panel pad stack"><h2>{shop.locked_until ? t(`${dateOf(shop.locked_until)} পর্যন্ত হিসাব বন্ধ`, `Locked up to ${dateOf(shop.locked_until)}`) : t('কোনো হিসাব বন্ধ করা নেই', 'Nothing is locked')}</h2>
        <p className="soft">{t('মাসের হিসাব মিলিয়ে নেওয়ার পর বন্ধ করুন। বন্ধ সময়ের বিল আর কেউ বাতিল করতে বা নতুন করে ঢোকাতে পারবে না।', 'Lock a month after you have checked it. Its bills cannot be cancelled then, and no bill can be added to it.')}</p>
        <Field label={t('কত তারিখ পর্যন্ত', 'Up to')}><DateBox value={day} onValue={setDay} max={todayYmd(-1)} /></Field>
        <div className="row wrap"><Btn look="main" className="grow" busy={busy} disabled={!day || day === shop.locked_until} onClick={() => put(day)}>{t('এই তারিখ পর্যন্ত বন্ধ করুন', 'Lock up to this day')}</Btn>{shop.locked_until && <Btn busy={busy} onClick={() => put(null)}>{t('খুলে দিন', 'Open again')}</Btn>}</div></div>;
}

/** Packages are bought on the website only: the phone apps show the package and nothing to buy. */
function Package() {
    const of = useLoad(() => api<{ shop: ShopInfo; buy_url: string | null }>('GET', 'subscription'), []);
    const web = !import.meta.env.VITE_API_URL;
    return <Loaded of={of}>{({ shop, buy_url }) => <div className="panel pad stack"><div className="head"><div className="grow"><h2>{shop.plan ? t(shop.plan.name_bn, shop.plan.name_en) : t('কোনো প্যাকেজ নেই', 'No package')}</h2><span className={shop.writable ? 'soft' : 'red'}>{shop.access_until && (shop.writable ? t(`${dateOf(shop.access_until)} পর্যন্ত চলবে`, `Runs until ${dateOf(shop.access_until)}`) : t(`${dateOf(shop.access_until)} শেষ হয়েছে`, `Ended ${dateOf(shop.access_until)}`))}</span></div>{web && buy_url && <a className="btn go" href={buy_url} target="_blank" rel="noopener">{t('প্যাকেজ দেখুন', 'See packages')}</a>}</div>
        {shop.plan && <div className="settle"><div><span>{t('কতজন ব্যবহার করতে পারবেন', 'People')}</span><b>{shop.plan.limits.users === null ? t('যত খুশি', 'No limit') : digits(shop.plan.limits.users)}</b></div><div><span>{t('কত রকম মাল রাখা যাবে', 'Items')}</span><b>{shop.plan.limits.products === null ? t('যত খুশি', 'No limit') : digits(shop.plan.limits.products)}</b></div></div>}
        {web && !buy_url && <p className="soft">{t('মেয়াদ বাড়াতে সাপোর্টে যোগাযোগ করুন।', 'Contact support to extend it.')} <a href={SITE}>{t('ওয়েবসাইট', 'Website')}</a></p>}</div>}</Loaded>;
}
