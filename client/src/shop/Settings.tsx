import { Desktop, UserPlus } from '@phosphor-icons/react';
import { useState } from 'react';
import { clock, dateOf, digits, plain, taka, todayYmd, when } from '../domain/format';
import { SITE } from '../lib/api';
import { getLang, setLang, t } from '../lib/i18n';
import type { Found } from '../lib/btprinter';
import { APP, bluetoothPrinters, openOut } from '../lib/native';
import { BLE, choice, choose, connect, forget, openDrawer, type Way, ways } from '../lib/printer';
import { connectScale, scaleReady, scaleSupported } from '../lib/scale';
import { api, can, get, keepMe, signOut, store, useApp } from '../lib/store';
import { sync } from '../lib/sync';
import type { Person, Receipt, ShopInfo } from '../lib/types';
import { saveTable } from '../lib/xlsx';
import { Box, Btn, Check, DateBox, Field, Loaded, Money, NumberBox, Pick, problem, say, Text, useBusy, useLoad } from '../ui/kit';
import { ReceiptBox } from './dialogs';
import { LockSetting } from './Lock';
import { type NoticeList, PushOffer } from './Notices';
import { Tabs } from './parts';

const role = (r: Person['role']) => ({ owner: t('মালিক', 'Owner'), manager: t('ম্যানেজার', 'Manager'), cashier: t('ক্যাশিয়ার', 'Cashier') })[r];
const setShop = (shop: ShopInfo) => keepMe({ ...get().me!, shop });

export function Settings({ tab }: { tab?: string }) {
    const all = [['me', t('আমার', 'Me')], ...(can('settings') ? [['shop', t('দোকান', 'Shop')], ['receipt', t('রসিদ', 'Receipt')], ['tax', t('VAT ও পয়েন্ট', 'VAT & points')], ['notices', t('খবর', 'Notices')]] : []), ['machines', t('প্রিন্টার ও স্কেল', 'Printer & scale')], ...(can('settings') ? [['people', t('কর্মচারী', 'Staff')], ['devices', t('ডিভাইস', 'Devices')], ...(get().me!.shop.plan?.features.branches ? [['branches', t('শাখা', 'Branches')]] : []), ['export', t('তথ্য নামান', 'Download data')], ['lock', t('হিসাব বন্ধ', 'Lock accounts')], ['package', t('প্যাকেজ', 'Package')]] : [])] as [string, string][];
    const here = all.some(([k]) => k === tab) ? tab! : can('settings') ? 'shop' : 'me';
    const Part = { me: MePart, shop: ShopPart, receipt: ReceiptPart, machines: Machines, people: People, devices: Devices, tax: Tax, notices: NoticePart, branches: Branches, export: Export, lock: Lock, package: Package }[here]!;
    return <div className="sheet-page slim"><h1>{t('সেটিংস', 'Settings')}</h1><Tabs at="settings" here={here} all={all} /><Part /></div>;
}

function MePart() {
    const me = useApp((s) => s.me)!;
    const waiting = useApp((s) => s.sales.filter((x) => x.status !== 'stored').length);
    const [busy, run] = useBusy();
    const [sure, setSure] = useState(false);
    return <div className="panel pad stack"><div className="head"><div className="grow"><h2>{me.user.name}</h2><span className="soft">{role(me.user.role)}, {me.shop.name}</span></div><span className="soft">{t('এই ডিভাইস', 'This device')}: {me.device.code}</span></div>
        <Field label={t('ভাষা', 'Language')}><Pick value={getLang()} onValue={setLang} options={[['bn', 'বাংলা'], ['en', 'English']]} /></Field>
        <LockSetting />
        <div className="row"><Btn onClick={() => openOut(`${SITE}privacy${getLang() === 'en' ? '?lang=en' : ''}`)}>{t('গোপনীয়তার কথা', 'Privacy')}</Btn></div>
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
    const [find, setFind] = useState(false);
    const [busy, run] = useBusy();
    const put = (n: typeof c) => { choose(n); setC(n); };
    const names: Record<Way, string> = { browser: APP ? t('ফোনের প্রিন্টার', 'Printer of the phone') : t('কম্পিউটারের প্রিন্টার', 'Printer of the computer'), usb: 'USB', serial: 'COM', bluetooth: 'Bluetooth' };
    const pick = (way: Way) => run(async () => {
        if (APP && way === 'bluetooth') return setFind(true);
        if (way === 'browser') return put({ ...c, way, name: null });
        const name = await connect(way, true).catch((e) => { if ((e as Error).name === 'NotFoundError') return null; throw new Error(t('প্রিন্টার যুক্ত হয়নি। চালু আছে কিনা এবং অন্য প্রোগ্রাম ব্যবহার করছে কিনা দেখুন।', 'The printer did not connect. Check that it is on and not used by another program.') + ` (${problem(e)})`); });
        if (name) { put({ ...c, way, name }); say(t(`${name} যুক্ত হয়েছে।`, `${name} is connected.`)); }
    });
    return <><p className="soft">{t('এগুলো শুধু এই ডিভাইসের জন্য।', 'These are for this device only.')}</p>
        <div className="panel pad stack"><h2>{t('রসিদ প্রিন্টার', 'Receipt printer')}</h2><Pick value={c.way} onValue={(w) => void pick(w)} options={ways().map((w) => [w, names[w]])} />
            <p>{c.way === 'browser' ? APP ? t('প্রিন্ট চাপলে ফোনের প্রিন্টের পাতা খুলবে, যেমন WiFi প্রিন্টার বা PDF।', 'Print opens the print page of the phone, for a WiFi printer or a PDF.') : t('প্রিন্ট চাপলে কম্পিউটারের প্রিন্টের জানালা খুলবে।', 'Print opens the print window of the computer.') : <>{t('যুক্ত আছে:', 'Connected:')} <b>{c.name}</b></>}</p>
            <Check on={c.auto} onValue={(auto) => put({ ...c, auto })}>{t('বিল হলেই নিজে থেকে প্রিন্ট হবে', 'Print every bill by itself')}</Check>
            {c.way !== 'browser' && <><Check on={c.drawer} onValue={(drawer) => put({ ...c, drawer })}>{t('নগদ বিলে ক্যাশ ড্রয়ার খুলবে', 'Open the cash drawer for cash bills')}</Check>{c.drawer && <Btn busy={busy} onClick={() => run(openDrawer)}>{t('ড্রয়ার খুলে দেখুন', 'Try the drawer')}</Btn>}</>}</div>
        {APP && find && <PhonePrinters onClose={() => setFind(false)} onDone={(at) => { forget(); put({ ...c, way: 'bluetooth', name: at.name, at }); setFind(false); say(t(`${at.name} যুক্ত হয়েছে।`, `${at.name} is connected.`)); }} />}
        {scaleSupported() && <div className="panel pad stack"><h2>{t('ডিজিটাল স্কেল', 'Digital scale')}</h2><p className="soft">{ready ? t('যুক্ত আছে। মাপা মাল বাছলে ওজন নেওয়ার বাটন আসবে।', 'Connected. A button to take the weight appears for loose goods.') : t('COM বা USB তারে লাগানো স্কেল। প্রতিবার ব্রাউজার খুললে একবার যুক্ত করতে হয়।', 'A scale on a COM or USB cable. Connect it once each time the browser is opened.')}</p>
            {!ready && <div className="row"><select className="input" style={{ width: 130 }} value={baud} onChange={(e) => setBaud(+e.target.value)} aria-label="Baud rate">{[2400, 4800, 9600, 19200].map((b) => <option key={b}>{b}</option>)}</select><Btn busy={busy} onClick={() => run(async () => { try { await connectScale(baud); setReady(true); } catch (e) { if ((e as Error).name !== 'NotFoundError') throw e; } })}>{t('স্কেল যুক্ত করুন', 'Connect the scale')}</Btn></div>}</div>}</>;
}

/** Bluetooth printers of the phone: first those it knows, then a search. A line of paper comes out before one is taken as connected. */
function PhonePrinters({ onClose, onDone }: { onClose: () => void; onDone: (p: Found) => void }) {
    const of = useLoad(async () => (await bluetoothPrinters()).paired(), []);
    const [busy, run] = useBusy();
    const take = (p: Found) => run(async () => {
        try { await (await (await bluetoothPrinters()).sendTo(p))(new Uint8Array([0x1b, 0x40, 0x0a, 0x0a])); } catch (e) { throw new Error(t('প্রিন্টার যুক্ত হয়নি। চালু আছে কিনা এবং অন্য ফোনে যুক্ত কিনা দেখুন।', 'The printer did not connect. Check that it is on and not in use by another phone.') + ` (${problem(e)})`); }
        onDone(p);
    });
    return <Box title={t('কোন প্রিন্টার?', 'Which printer?')} onClose={onClose} foot={<Btn busy={busy} onClick={() => run(async () => { const p = await (await bluetoothPrinters()).nearby(BLE); if (p) await take(p); })}>{t('আশপাশে খুঁজুন', 'Search nearby')}</Btn>}>
        <Loaded of={of}>{(list) => list.length ? <div className="chooser">{list.map((p) => <button type="button" key={p.address} className="btn" disabled={busy} onClick={() => void take(p)}>{p.name}</button>)}</div> : <p>{t('ফোনের Bluetooth সেটিংসে প্রিন্টারটি আগে যুক্ত (pair) করুন। PIN চাইলে সাধারণত 0000 বা 1234।', 'Pair the printer in the Bluetooth settings of the phone first. The PIN is usually 0000 or 1234.')}</p>}</Loaded></Box>;
}

interface Team { staff: Person[]; branches: { id: number; name: string; address: string | null; is_default: boolean }[]; devices: { id: number; code: string; name: string | null; platform: string | null; last_seen_at: string | null; branch_id: number; revoked: boolean; this: boolean }[] }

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
        <Loaded of={of}>{(d) => <div className="panel"><table className="list"><tbody>{d.devices.map((x) => <tr key={x.id}><td><div className="row"><Desktop size={24} /><div><b>{x.code}</b> {x.name}{x.this && <span className="tag"> {t('এটি', 'This one')}</span>}<div className="soft small">{x.last_seen_at && when(x.last_seen_at)}</div></div></div></td>{d.branches.length > 1 && <td><select className="input" value={x.branch_id} disabled={busy} aria-label={t('কোন শাখার', 'Branch')} onChange={(e) => run(async () => { of.setData(await api('PUT', `devices/${x.id}`, { revoked: x.revoked, branch_id: +e.target.value })); if (x.this) await moved(); })}>{d.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></td>}<td className="num">{!x.this && <Btn look={x.revoked ? 'plain' : 'bad'} busy={busy} onClick={() => run(async () => of.setData(await api('PUT', `devices/${x.id}`, { revoked: !x.revoked })))}>{x.revoked ? t('আবার চালু করুন', 'Allow again') : t('বন্ধ করুন', 'Block')}</Btn>}</td></tr>)}</tbody></table></div>}</Loaded></>;
}

/** Another branch has other stock, so everything is fetched again. */
const moved = async () => { await store().set('catalogAt', ''); await sync(); };

const put = (settings: Partial<ShopInfo['settings']>) => { const { name, phone, address } = get().me!.shop; return api<{ shop: ShopInfo }>('PUT', 'settings', { name, phone, address, settings }).then((r) => { setShop(r.shop); say(t('রাখা হয়েছে।', 'Saved.')); }); };

function Tax() {
    const shop = useApp((s) => s.me!.shop);
    const s = shop.settings;
    const [v, set] = useState({ vat: s.vat, vat_bp: s.vat_bp as number | null, vat_bin: s.vat_bin ?? '' });
    const [p, setP] = useState({ points: s.points, point_per: s.point_per as number | null, point_value: s.point_value as number | null });
    const [busy, run] = useBusy();
    return <><div className="panel pad stack"><h2>VAT</h2><Check on={v.vat} onValue={(vat) => set({ ...v, vat })}>{t('দোকান VAT নিবন্ধিত, বিলে VAT দেখাবে', 'The shop is VAT registered. Show VAT on bills')}</Check>
        {v.vat && <><div className="grid2"><Field label={t('দোকানের BIN', 'BIN of the shop')}><Text inputMode="numeric" value={v.vat_bin} onValue={(vat_bin) => set({ ...v, vat_bin })} maxLength={30} /></Field><Field label={t('সাধারণ হার', 'Usual rate')} hint={t('কোনো মালের আলাদা হার থাকলে মালের পাতায় বসান', 'An item with its own rate has it on its page')}><NumberBox places={2} unit="%" value={v.vat_bp} onValue={(vat_bp) => set({ ...v, vat_bp })} /></Field></div>
            <p className="soft">{t('আপনার বিক্রির দামের ভেতরেই VAT ধরা হবে, কাস্টমারের বিল বাড়বে না। রসিদের পাতা থেকে মূসক-৬.৩ চালান প্রিন্ট করা যাবে।', 'VAT is counted inside your prices, so bills do not grow. Mushak-6.3 is printed from the receipt.')}</p></>}
        <Btn look="main" busy={busy} disabled={v.vat && (!v.vat_bin.trim() || v.vat_bp === null || v.vat_bp > 10000)} onClick={() => run(() => put({ vat: v.vat, vat_bp: v.vat_bp ?? 0, vat_bin: v.vat_bin.trim() || null }))}>{t('রাখুন', 'Save')}</Btn></div>
        {shop.plan?.features.loyalty && <div className="panel pad stack"><h2>{t('নিয়মিত কাস্টমারের পয়েন্ট', 'Points for regular customers')}</h2><Check on={p.points} onValue={(points) => setP({ ...p, points })}>{t('বিলে কাস্টমারের নাম থাকলে পয়েন্ট জমবে', 'Bills with a customer earn points')}</Check>
            {p.points && <><div className="grid2"><Field label={t('কত টাকায় ১ পয়েন্ট', 'Taka for 1 point')}><Money value={p.point_per} onValue={(point_per) => setP({ ...p, point_per })} /></Field><Field label={t('১ পয়েন্টের দাম', 'Worth of 1 point')}><Money value={p.point_value} onValue={(point_value) => setP({ ...p, point_value })} /></Field></div>
                {!!p.point_per && !!p.point_value && <p className="note">{t(`${taka(100000)} কিনলে ${taka(Math.floor(100000 / p.point_per) * p.point_value)} ফেরত পাবেন।`, `Buying for ${taka(100000)} gives ${taka(Math.floor(100000 / p.point_per) * p.point_value)} back.`)}</p>}</>}
            <Btn look="main" busy={busy} disabled={p.points && (!p.point_per || p.point_per < 100 || !p.point_value)} onClick={() => run(() => put({ points: p.points, point_per: p.point_per ?? s.point_per, point_value: p.point_value ?? s.point_value }))}>{t('রাখুন', 'Save')}</Btn></div>}</>;
}

function NoticePart() {
    const s = useApp((x) => x.me!.shop.settings);
    const of = useLoad(() => api<NoticeList>('GET', 'notices'), []);
    const [mute, setMute] = useState(s.mute);
    const [bp, setBp] = useState<number | null>(s.alert_discount_bp);
    const [hour, setHour] = useState(s.summary_hour);
    const [busy, run] = useBusy();
    const kinds: [string, string][] = [['summary', t('রাতে দিনের হিসাব', 'The sums of the day, at night')], ['cash', t('ক্যাশ ক্লোজিংয়ে গরমিল', 'Cash that does not match')], ['void', t('কর্মচারী বিল বাতিল করলে', 'Staff cancelled a bill')], ['discount', t('বেশি ছাড় দিলে', 'A large discount')], ['price', t('কেউ দাম বদলালে', 'Somebody changed a price')], ['stock', t('স্টক কমিয়ে বা মিলিয়ে লিখলে', 'Stock written off or corrected')], ['low', t('মাল ফুরিয়ে এলে', 'Goods running out')]];
    return <><div className="panel pad stack"><h2>{t('কোন খবর চান', 'What do you want to know?')}</h2>{kinds.map(([k, name]) => <Check key={k} on={!mute.includes(k)} onValue={(on) => setMute(on ? mute.filter((m) => m !== k) : [...mute, k])}>{name}</Check>)}
        <div className="grid2"><Field label={t('কত শতাংশের বেশি ছাড়ে জানাব', 'Tell me of discounts above')}><NumberBox places={2} unit="%" value={bp} onValue={setBp} /></Field><Field label={t('দিনের হিসাব কখন', 'Sums of the day at')}><select className="input" value={hour} onChange={(e) => setHour(+e.target.value)}>{[18, 19, 20, 21, 22, 23].map((h) => <option key={h} value={h}>{clock(`2026-01-01T${h}:00:00+06:00`)}</option>)}</select></Field></div>
        <Btn look="main" busy={busy} disabled={bp === null || bp > 10000} onClick={() => run(() => put({ mute, alert_discount_bp: bp!, summary_hour: hour }))}>{t('রাখুন', 'Save')}</Btn></div>
        <Loaded of={of}>{(d) => <PushOffer list={d} onDone={(push) => of.setData({ ...d, push })} />}</Loaded></>;
}

function Branches() {
    const of = useLoad(() => api<Team>('GET', 'staff'), []);
    const limit = useApp((s) => s.me!.shop.plan?.limits.branches ?? null);
    const [open, setOpen] = useState<{ id?: number; name: string; address: string } | null>(null);
    const [busy, run] = useBusy();
    return <Loaded of={of}>{(d) => <><div className="head"><p className="soft grow">{t('প্রতিটি শাখার স্টক ও ক্যাশ আলাদা। কোন ডিভাইস কোন শাখার তা “ডিভাইস” থেকে ঠিক করুন।', 'Each branch has its own stock and cash. Choose the branch of a device under “Devices”.')}</p>{(limit === null || d.branches.length < limit) && <Btn look="main" onClick={() => setOpen({ name: '', address: '' })}>{t('নতুন শাখা', 'New branch')}</Btn>}</div>
        <div className="panel"><table className="list"><tbody>{d.branches.map((b) => <tr key={b.id} className="tap" onClick={() => setOpen({ id: b.id, name: b.name, address: b.address ?? '' })}><td><b>{b.name}</b><div className="soft small">{b.address}</div></td><td className="num soft">{t(`${digits(d.devices.filter((x) => x.branch_id === b.id && !x.revoked).length)}টি ডিভাইস`, `${d.devices.filter((x) => x.branch_id === b.id && !x.revoked).length} devices`)}</td></tr>)}</tbody></table></div>
        {open && <Box title={open.id ? t('শাখার তথ্য', 'Branch') : t('নতুন শাখা', 'New branch')} onClose={() => setOpen(null)} foot={<Btn look="main" big busy={busy} disabled={!open.name.trim()} onClick={() => run(async () => { of.setData(await api('POST', 'branches', { ...open, address: open.address || null })); setOpen(null); void sync(); })}>{t('রাখুন', 'Save')}</Btn>}><Field label={t('নাম', 'Name')}><Text autoFocus value={open.name} onValue={(name) => setOpen({ ...open, name })} maxLength={120} placeholder={t('যেমন: বাজার শাখা', 'For example: Market branch')} /></Field><Field label={t('ঠিকানা', 'Address')}><Text value={open.address} onValue={(address) => setOpen({ ...open, address })} maxLength={190} /></Field></Box>}</>}</Loaded>;
}

/** Everything the shop has written, as files the owner keeps. */
function Export() {
    const [as, setAs] = useState<'xlsx' | 'csv'>('xlsx');
    const [now, setNow] = useState('');
    const kinds: [string, string][] = [['products', t('মালপত্র ও দাম', 'Goods and prices')], ['stock', t('স্টকের ওঠানামা', 'Stock movements')], ['sales', t('সব বিল', 'All bills')], ['sale_items', t('বিলের মালের তালিকা', 'Items of the bills')], ['payments', t('বিলের টাকা কীভাবে এসেছে', 'How bills were paid')], ['customers', t('কাস্টমার ও বাকি', 'Customers and dues')], ['dues', t('বাকির খাতা', 'The due book')], ['suppliers', t('সাপ্লায়ারের খাতা', 'The supplier book')], ['cash', t('ক্যাশ ও অ্যাকাউন্ট', 'Cash and accounts')]];
    const MONEY = /^(retail|wholesale|due|subtotal|discount|rounding|total|vat|unit_price|amount|cost)$/;
    const take = async (kind: string, name: string) => {
        setNow(kind);
        try {
            const rows: Record<string, string | number | null>[] = [];
            for (let page = 1, more = true; more; page++) { const r = await api<{ rows: typeof rows; more: boolean }>('GET', `export/${kind}?page=${page}`, undefined, 60); rows.push(...r.rows); more = r.more; }
            if (!rows.length) return say(t('এখানে এখনো কিছু লেখা নেই।', 'Nothing is written here yet.'));
            const cols = Object.keys(rows[0]);
            saveTable(`${name} ${todayYmd()}`, [cols, ...rows.map((r) => cols.map((c) => (r[c] !== null && MONEY.test(c) ? Number(r[c]) / 100 : r[c])))], as);
        } catch (e) { say(problem(e), true); } finally { setNow(''); }
    };
    return <><p className="soft">{t('আপনার দোকানের সব হিসাব আপনার। যখন খুশি নামিয়ে রাখুন। টাকার ঘর টাকায়, ওজন গ্রামে।', 'All of it is yours. Money is in taka, weights are in grams.')}</p><Pick value={as} onValue={setAs} options={[['xlsx', 'Excel'], ['csv', 'CSV']]} />
        <div className="panel"><table className="list"><tbody>{kinds.map(([k, name]) => <tr key={k}><td><b>{name}</b></td><td className="num"><Btn busy={now === k} disabled={!!now} onClick={() => void take(k, name)}>{t('নামান', 'Download')}</Btn></td></tr>)}</tbody></table></div></>;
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
