import { Check as Tick, Image as ImageIcon, MagnifyingGlass, Moped, Printer, UserPlus, WhatsappLogo } from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { lineTotal, qtyForAmount } from '../domain/calc';
import { amountOf, baseName, digits, latin, taka } from '../domain/format';
import { overCap, priceFor } from '../domain/scan';
import { receiptText, waLink } from '../domain/share';
import { SITE } from '../lib/api';
import { scanWith } from '../lib/camera';
import { t } from '../lib/i18n';
import { APP, openOut, shareFile } from '../lib/native';
import { choice, printCanvas } from '../lib/printer';
import { printInvoice, printMushak } from '../lib/prints';
import { drawReceipt, METHOD, methodName } from '../lib/receipt';
import { scaleReady, weightNow } from '../lib/scale';
import { finish, sums } from '../lib/sell';
import { api, can, get, setCart, useApp, usePending } from '../lib/store';
import type { Address, Cart, CartLine, Method, Payment, Product, Receipt, Unit } from '../lib/types';
import { Box, Btn, Check, Empty, Field, Money, NumberBox, Pick, problem, say, Text } from '../ui/kit';

// ------------------------------------------------------------------ how much?

/** Weight gives the price, an amount gives the weight. Whatever was typed last decides. */
export function HowMuch({ product, start, tier, onDone, onClose }: { product: Product; start?: Unit; tier: Cart['tier']; onDone: (unit: Unit, qty: number, amount: number | null) => void; onClose: () => void }) {
    const [unit, setUnit] = useState(start ?? product.units.find((u) => u.is_default) ?? product.units[0]);
    const loose = product.base !== 'pc';
    const [qty, setQty] = useState<number | null>(null);
    const [amount, setAmount] = useState<number | null>(null);
    const price = priceFor(unit, tier) ?? 0;
    const perKg = loose && unit.factor <= 1000;
    const q = amount !== null && price ? qtyForAmount(amount, price, unit.factor) : qty;
    const pay = amount ?? (qty !== null ? lineTotal(qty, price, unit.factor) : null);
    const ok = q !== null && q > 0;
    const add = () => { if (ok) onDone(unit, q, amount); };
    return <Box title={product.name_bn} onClose={onClose} foot={<Btn look="main" big onClick={add} disabled={!ok}>{ok ? t(`যোগ করুন · ${taka(pay!)}`, `Add · ${taka(pay!)}`) : t('যোগ করুন', 'Add')}</Btn>}>
        <form onSubmit={(e) => { e.preventDefault(); add(); }} className="stack">
            {product.units.length > 1 && <Pick value={unit.id} options={product.units.map((u) => [u.id, u.name_bn])} onValue={(id) => { setUnit(product.units.find((u) => u.id === id)!); setQty(null); setAmount(null); }} />}
            <div className={loose ? 'grid2' : ''}>
                <Field label={perKg ? t('ওজন', 'Weight') : t('কয়টি', 'How many')}>
                    {perKg ? <NumberBox autoFocus className="huge" places={3} unit={baseName(product.base, true)} value={amount !== null ? q : qty} onValue={(v) => { setAmount(null); setQty(v); }} />
                        : <NumberBox autoFocus className="huge" places={0} value={qty === null ? null : qty / unit.factor} onValue={(v) => { setAmount(null); setQty(v === null ? null : v * unit.factor); }} />}
                </Field>
                {loose && <Field label={t('কত টাকার', 'For how much')}><Money className="huge" value={pay} onValue={setAmount} /></Field>}
            </div>
            {perKg && <div className="grid2">
                <div className="chips">{[250, 500, 1000, 2000].map((g) => <button type="button" key={g} onClick={() => { setAmount(null); setQty(g); }}>{amountOf(g, product.base)}</button>)}</div>
                <div className="chips">{[2000, 5000, 10000, 20000].map((p) => <button type="button" key={p} onClick={() => setAmount(p)}>{taka(p)}</button>)}</div>
            </div>}
            {perKg && scaleReady() && <Btn onClick={() => { const w = weightNow(); if (w) { setAmount(null); setQty(w); } else say(t('স্কেল থেকে ওজন আসছে না।', 'No weight from the scale.'), true); }}>{t('স্কেলের ওজন নিন', 'Take the weight from the scale')}</Btn>}
            <p className="soft">{taka(price)} / {unit.name_bn}</p>
            <button hidden />
        </form>
    </Box>;
}

// ------------------------------------------------------------------ one line of the bill

export function EditLine({ line, onSave, onRemove, onClose }: { line: CartLine; onSave: (c: Partial<CartLine>) => void; onRemove: () => void; onClose: () => void }) {
    const loose = line.base !== 'pc' && line.factor <= 1000;
    const [qty, setQty] = useState<number | null>(line.qty);
    const [price, setPrice] = useState<number | null>(line.price);
    const [discount, setDiscount] = useState<number | null>(line.discount || null);
    const [touched, setTouched] = useState(false);
    const save = () => { if (qty && price !== null) { onSave({ ...(touched ? { qty, amount: null } : {}), price, discount: discount ?? 0 }); onClose(); } };
    return <Box title={line.name_bn} onClose={onClose} foot={<><Btn look="bad" onClick={() => { onRemove(); onClose(); }}>{t('বাদ দিন', 'Remove')}</Btn><Btn look="main" onClick={save} disabled={!qty || price === null}>{t('ঠিক আছে', 'Save')}</Btn></>}>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); save(); }}>
            <Field label={loose ? t('ওজন', 'Weight') : t('কয়টি', 'How many') + ` (${line.unit_bn})`}>
                {loose ? <NumberBox autoFocus className="huge" places={3} unit={baseName(line.base, true)} value={qty} onValue={(v) => { setQty(v); setTouched(true); }} />
                    : <NumberBox autoFocus className="huge" places={0} value={qty === null ? null : qty / line.factor} onValue={(v) => { setQty(v === null ? null : v * line.factor); setTouched(true); }} />}
            </Field>
            <div className="grid2">
                <Field label={t('দর', 'Price') + ` / ${line.unit_bn}`}><Money value={price} onValue={setPrice} disabled={!can('approve')} /></Field>
                <Field label={t('এই মালে ছাড়', 'Discount on this item')}><Money value={discount} onValue={setDiscount} /></Field>
            </div>
            <button hidden />
        </form>
    </Box>;
}

// ------------------------------------------------------------------ whose bill?

export function ChooseCustomer({ onDone, onClose }: { onDone: (c: Cart['customer']) => void; onClose: () => void }) {
    const customers = useApp((s) => s.customers);
    const { due } = usePending();
    const [q, setQ] = useState('');
    const [adding, setAdding] = useState(false);
    const [name, setName] = useState('');
    const [phone, setPhone] = useState('');
    const found = useMemo(() => {
        const s = latin(q.trim().toLowerCase());
        return customers.filter((c) => !s || latin(c.name.toLowerCase()).includes(s) || (c.phone ?? '').includes(s.replace(/^0/, '')) || c.member_no === s).sort((a, b) => b.due - a.due).slice(0, 30);
    }, [q, customers]);
    if (adding) return <Box title={t('নতুন কাস্টমার', 'New customer')} onClose={() => setAdding(false)} foot={<Btn look="main" disabled={!name.trim()} onClick={() => onDone({ uuid: crypto.randomUUID(), name: name.trim(), phone: phone.trim() || null })}>{t('যোগ করুন', 'Add')}</Btn>}>
        <Field label={t('নাম', 'Name')}><Text autoFocus value={name} onValue={setName} maxLength={120} /></Field>
        <Field label={t('মোবাইল', 'Mobile')} hint={t('না থাকলেও চলবে', 'Not required')}><Text value={phone} onValue={setPhone} inputMode="tel" maxLength={20} /></Field>
    </Box>;
    return <Box title={t('কাস্টমার বাছুন', 'Choose the customer')} onClose={onClose}>
        <div className="row"><Text autoFocus value={q} onValue={setQ} placeholder={t('নাম বা মোবাইল', 'Name or mobile')} /><Btn onClick={() => { setName(/^[\d০-৯+\s-]+$/.test(q) ? '' : q); setPhone(/^[\d০-৯+\s-]+$/.test(q) ? q : ''); setAdding(true); }}><UserPlus size={20} />{t('নতুন', 'New')}</Btn></div>
        <div style={{ margin: '0 -18px -18px' }}>
            <table className="list"><tbody>{found.map((c) => { const d = c.due + (due.get(c.uuid) ?? 0); return <tr key={c.uuid} className="tap" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') onDone({ uuid: c.uuid, name: c.name, phone: c.phone }); }} onClick={() => onDone({ uuid: c.uuid, name: c.name, phone: c.phone })}>
                <td><b>{c.name}</b><div className="soft small">{[c.phone && digits(c.phone.replace(/^880/, '0')), c.member_no && `${t('কার্ড', 'Card')} ${digits(c.member_no)}`, c.points > 0 && t(`${digits(c.points)} পয়েন্ট`, `${c.points} points`)].filter(Boolean).join(' · ')}</div></td><td className="num">{d > 0 && <span className="red">{t('বাকি', 'Due')} {taka(d)}</span>}</td></tr>; })}</tbody></table>
            {!found.length && <Empty icon={<MagnifyingGlass size={34} />} title={t('এই নামে কেউ নেই', 'Nobody by this name')} />}
        </div>
    </Box>;
}

// ------------------------------------------------------------------ taking the money

const APPS: Method[] = ['bkash', 'nagad', 'rocket'];

export function Pay({ onDone, onClose, onCustomer }: { onDone: (r: Receipt, change: number) => void; onClose: () => void; onCustomer: () => void }) {
    const cart = useApp((s) => s.cart);
    const shop = useApp((s) => s.me!.shop);
    const products = useApp((s) => s.products);
    const total = sums(cart).total;
    const swap = cart.exchange ? Math.min(cart.exchange.amount, total) : 0;
    const [paid, setPaid] = useState<Partial<Record<Method, number | null>>>({ cash: total - swap });
    const [seen, setSeen] = useState(false);
    const [busy, setBusy] = useState(false);
    const [touched, setTouched] = useState(false);
    const online = useApp((s) => s.online);
    const buyer = useApp((s) => s.customers.find((c) => c.uuid === cart.customer?.uuid));
    const usedPoints = usePending().points.get(cart.customer?.uuid ?? '') ?? 0;
    const worth = Math.max(1, shop.settings.point_value);
    // The server counts the points, so they pay only while it can be reached.
    const pointMoney = online && shop.settings.points && shop.plan?.features.loyalty && buyer ? Math.max(0, buyer.points * worth - usedPoints) : 0;
    const [sending, setSending] = useState(false);
    const methods: Method[] = ['cash', ...APPS, 'card', ...(pointMoney > 0 ? ['points' as const] : []), ...(cart.delivery ? ['cod' as const] : []), 'due'];
    const sum = (skip?: Method) => swap + methods.reduce((a, m) => (m === skip ? a : a + (paid[m] ?? 0)), 0);
    const rest = total - sum();
    const change = Math.max(0, Math.min(-rest, paid.cash ?? 0));      // only cash can give change
    const app = [...APPS, 'card' as const].find((m) => (paid[m] ?? 0) > 0);
    const over = -rest > (paid.cash ?? 0);
    const needsName = (paid.due ?? 0) > 0 && !cart.customer;
    // The server refuses such a bill of a cashier, so it must not be made here first.
    const limit = buyer?.credit_limit ?? null;
    const past = limit === null || !(paid.due ?? 0) ? 0 : buyer!.due + paid.due! - limit;
    const byPoints = paid.points ?? 0;
    const badPoints = byPoints > pointMoney || byPoints % worth !== 0;
    const ready = rest <= 0 && !over && !badPoints && !needsName && (past <= 0 || can('approve')) && (!app || seen);
    const high = cart.lines.filter((l) => { const u = products.find((p) => p.id === l.product_id)?.units.find((x) => x.id === l.unit_id); return u && overCap(u, l.price); });
    /** The name of a way takes all that is still open. The first choice replaces the cash that was filled in for you. */
    const fill = (m: Method) => {
        const others = touched ? sum(m) : swap;
        const open = Math.max(0, total - others);
        setPaid({ ...(touched ? paid : {}), [m]: (m === 'points' ? Math.floor(Math.min(open, pointMoney) / worth) * worth : open) || null });
        setTouched(true);
        setSeen(false);
    };
    const done = async () => {
        if (!ready || busy) return;
        setBusy(true);
        const list: Payment[] = methods.filter((m) => (paid[m] ?? 0) > 0).map((m) => (m === 'cash' ? { method: m, amount: paid.cash! - change, tendered: paid.cash! } : { method: m, amount: paid[m]! }));
        if (swap) list.push({ method: 'exchange', amount: swap, ref: cart.exchange!.uuid });
        try { const sale = await finish(list.filter((p) => p.amount > 0)); onDone(sale.receipt, change); } catch (e) { say(problem(e), true); setBusy(false); }
    };
    return <Box title={t('টাকা নিন', 'Take the money')} onClose={onClose} foot={<Btn look="main" big busy={busy} disabled={!ready} onClick={done}>{(paid.cod ?? 0) > 0 && !paid.cash && !app ? t('ডেলিভারিতে দিন', 'Send it out') : (paid.due ?? 0) === total ? t('বাকি রাখুন', 'Keep as due') : t('টাকা পেলাম', 'Money received')}</Btn>}>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); void done(); }}>
            <div className="sum-big"><span>{t('মোট', 'Total')}</span><b>{taka(total)}</b></div>
            {high.length > 0 && <p className="note bad">{t(`নির্ধারিত দামের চেয়ে বেশি ধরা হয়েছে: ${high.map((l) => l.name_bn).join(', ')}`, `Above the printed or fixed price: ${high.map((l) => l.name_en ?? l.name_bn).join(', ')}`)}</p>}
            {swap > 0 && <p className="note">{t(`বদলের জমা ${taka(swap)} বাদ যাবে।`, `${taka(swap)} from the exchange is taken off.`)}{cart.exchange!.amount > total && ' ' + t(`কাস্টমারকে ${taka(cart.exchange!.amount - total)} নগদ ফেরত দিন।`, `Give ${taka(cart.exchange!.amount - total)} back in cash.`)}</p>}
            <div className="paylist">{methods.map((m) => <div key={m} className={`p ${(paid[m] ?? 0) > 0 ? 'on' : ''}`}>
                <button type="button" onClick={() => fill(m)}>{methodName(m)}{m === 'points' && <small className="soft"> {t(`আছে ${taka(pointMoney)}`, `has ${taka(pointMoney)}`)}</small>}</button>
                <Money value={paid[m] ?? null} autoFocus={m === 'cash'} aria-label={methodName(m)} onValue={(v) => { setPaid({ ...paid, [m]: v }); setTouched(true); if (m !== 'cash') setSeen(false); }} />
            </div>)}</div>
            <div className="chips">{[...new Set([total - swap, ...[10000, 20000, 50000, 100000].filter((n) => n > total - swap)])].slice(0, 5).map((n) => <button type="button" key={n} onClick={() => { setPaid({ cash: n }); setTouched(true); }}>{n === total - swap ? t('ঠিক ', 'Exact ') : ''}{taka(n)}</button>)}</div>
            {(paid.due ?? 0) > 0 && (cart.customer ? <p>{t('বাকি থাকবে:', 'Due from:')} <b>{cart.customer.name}</b>{buyer && buyer.due > 0 && <span className="soft"> · {t('আগের বাকি', 'already owes')} {taka(buyer.due)}</span>}</p> : <Btn look="go" onClick={onCustomer}><UserPlus size={20} />{t('কার বাকি? নাম দিন', 'Whose due? Add a name')}</Btn>)}
            {past > 0 && <p className="note bad">{t(`বাকির সীমা ${taka(limit!)}। এই বিলে ${taka(past)} বেশি হচ্ছে।`, `The credit limit is ${taka(limit!)}. This bill goes ${taka(past)} over it.`)}{!can('approve') && ' ' + t('কিছু টাকা নিন, বা ম্যানেজারকে বিলটি করতে বলুন।', 'Take some money now, or let the manager make the bill.')}</p>}
            {badPoints && <p className="note bad">{t(`পয়েন্টে সর্বোচ্চ ${taka(Math.floor(Math.min(total, pointMoney) / worth) * worth)} দেওয়া যাবে, ${taka(worth)}-এর গুণিতকে।`, `Points can pay up to ${taka(Math.floor(Math.min(total, pointMoney) / worth) * worth)}, in steps of ${taka(worth)}.`)}</p>}
            {app && app !== 'card' && shop.bangla_qr && <div className="row" style={{ alignItems: 'flex-start' }}><img src={shop.bangla_qr} alt="Bangla QR" style={{ width: 170, height: 170, objectFit: 'contain', border: '1px solid var(--line)' }} /><p>{t('কাস্টমারকে এই QR দেখান।', 'Show this QR to the customer.')}<br /><b style={{ fontSize: 24 }}>{taka(paid[app] ?? 0)}</b></p></div>}
            {app && <Check on={seen} onValue={setSeen}>{t(`${METHOD[app][0]}: ${taka(paid[app] ?? 0)} এসেছে, দেখে নিয়েছি`, `${METHOD[app][1]}: I have seen that ${taka(paid[app] ?? 0)} arrived`)}</Check>}
            {rest > 0 ? <div className="sum-big red"><span>{t('আরও লাগবে', 'Still to pay')}</span><b>{taka(rest)}</b></div> : <div className="sum-big"><span>{over ? t('বেশি লেখা হয়েছে', 'Too much is written') : t('ফেরত দিন', 'Change')}</span><b className={over ? 'red' : ''}>{taka(over ? -rest : change)}</b></div>}
            {shop.settings.vat && <Field label={t('ক্রেতার BIN', 'BIN of the buyer')} hint={t('শুধু মূসক চালান চাইলে', 'Only for a VAT invoice')}><Text value={cart.buyer_bin ?? ''} onValue={(buyer_bin) => setCart({ ...cart, buyer_bin })} inputMode="numeric" maxLength={30} /></Field>}
            {shop.plan?.features.delivery && (cart.delivery ? <div className="chosen"><Moped size={22} /><span className="grow cut"><b>{cart.delivery.name}</b>, {cart.delivery.address}{cart.delivery.charge > 0 && ` · ${t('চার্জ', 'charge')} ${taka(cart.delivery.charge)}`}</span><Btn look="bare" onClick={() => setSending(true)}>{t('বদলান', 'Change')}</Btn></div>
                : <Btn onClick={() => setSending(true)}><Moped size={22} />{t('বাড়িতে পৌঁছে দেব', 'Deliver to the home')}</Btn>)}
            <button hidden />
        </form>
        {sending && <SendTo onClose={() => setSending(false)} onDone={(delivery) => {
            setCart({ ...cart, delivery });
            setSending(false);
            const { cod, ...rest } = paid;
            if (delivery && !touched) { setPaid({ cod: total - swap }); setTouched(true); } else if (!delivery && cod) { setPaid({ ...rest, cash: (rest.cash ?? 0) + cod }); }
        }} />}
    </Box>;
}

/** Where the goods go. The money can be paid now or to the rider. */
function SendTo({ onDone, onClose }: { onDone: (d: Address | null) => void; onClose: () => void }) {
    const cart = useApp((s) => s.cart);
    const known = useApp((s) => s.customers.find((c) => c.uuid === cart.customer?.uuid));
    const [v, set] = useState<Address>(cart.delivery ?? { name: cart.customer?.name ?? '', phone: (cart.customer?.phone ?? '').replace(/^880/, '0'), address: known?.address ?? '', charge: 0, note: null });
    const ok = v.name.trim() && v.address.trim();
    const save = () => { if (ok) onDone({ ...v, name: v.name.trim(), phone: v.phone?.trim() || null, address: v.address.trim(), note: v.note?.trim() || null }); };
    return <Box title={t('কোথায় পৌঁছাবে?', 'Where does it go?')} onClose={onClose} foot={<>{cart.delivery && <Btn look="bad" onClick={() => onDone(null)}>{t('ডেলিভারি লাগবে না', 'No delivery')}</Btn>}<Btn look="main" disabled={!ok} onClick={save}>{t('ঠিক আছে', 'Save')}</Btn></>}>
        <div className="grid2"><Field label={t('নাম', 'Name')}><Text autoFocus={!v.name} value={v.name} onValue={(name) => set({ ...v, name })} maxLength={120} /></Field><Field label={t('মোবাইল', 'Mobile')}><Text value={v.phone ?? ''} onValue={(phone) => set({ ...v, phone })} inputMode="tel" maxLength={20} /></Field></div>
        <Field label={t('ঠিকানা', 'Address')}><Text autoFocus={!!v.name} value={v.address} onValue={(address) => set({ ...v, address })} maxLength={255} placeholder={t('বাসা, রোড, এলাকা', 'House, road, area')} /></Field>
        <div className="grid2"><Field label={t('ডেলিভারি চার্জ', 'Delivery charge')} hint={t('বিলের বাইরে, ডেলিভারিম্যান আনবেন', 'On top of the bill, brought by the rider')}><Money value={v.charge || null} onValue={(c) => set({ ...v, charge: c ?? 0 })} /></Field><Field label={t('কিছু বলার থাকলে', 'Note')}><Text value={v.note ?? ''} onValue={(note) => set({ ...v, note })} maxLength={190} /></Field></div>
    </Box>;
}

// ------------------------------------------------------------------ the receipt

const print = async (r: Receipt, drawer: boolean) => {
    const s = get().me!.shop.settings;
    await printCanvas(await drawReceipt(r, s.receipt_width, s.receipt_lang, s.receipt_footer), s.receipt_width, drawer);
};

/** Opens the shopkeeper's own WhatsApp with the text and the link. They press Send themselves. */
export async function shareReceipt(r: Receipt) {
    void api('POST', 'shared', { kind: 'receipt' }).catch(() => {});
    openOut(waLink(receiptText(r, r.token ? `${SITE}r/${r.token}` : null), r.customer?.phone));
}

/** The picture of the receipt, for WhatsApp or any other app of the phone. */
async function sharePicture(r: Receipt, note?: string) {
    const s = get().me!.shop.settings;
    const canvas = await drawReceipt(r, s.receipt_width, s.receipt_lang, s.receipt_footer, note);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
    void api('POST', 'shared', { kind: 'receipt' }).catch(() => {});
    if (blob) await shareFile(blob, `${r.memo_no}.png`, `${t('মেমো', 'Memo')} ${r.memo_no}`);
}

export function ReceiptBox({ receipt, change, onClose, fresh, note }: { receipt: Receipt; change?: number; onClose: () => void; fresh?: boolean; note?: string }) {
    const share = useApp((s) => s.me!.share);
    const shop = useApp((s) => s.me!.shop);
    const paper = useRef<HTMLDivElement>(null);
    const [busy, setBusy] = useState(false);
    const run = async (drawer: boolean) => { setBusy(true); try { await print(receipt, drawer); } catch (e) { say(problem(e), true); } setBusy(false); };
    useEffect(() => {
        let on = true;
        void drawReceipt(receipt, shop.settings.receipt_width, shop.settings.receipt_lang, shop.settings.receipt_footer, note).then((c) => { if (on) paper.current?.replaceChildren(c); });
        if (fresh && choice().auto) void run(receipt.payments.some((p) => p.method === 'cash'));
        return () => { on = false; };
    }, []); // eslint-disable-line
    return <Box title={`${t('মেমো', 'Memo')} ${receipt.memo_no}`} onClose={onClose} foot={<>
        <Btn busy={busy} onClick={() => void run(!!fresh && receipt.payments.some((p) => p.method === 'cash'))}><Printer size={22} />{t('প্রিন্ট', 'Print')}</Btn>
        {share && <Btn onClick={() => void shareReceipt(receipt)}><WhatsappLogo size={22} />{t('WhatsApp-এ শেয়ার', 'WhatsApp')}</Btn>}
        {share && APP && <Btn onClick={() => void sharePicture(receipt, note).catch((e) => say(problem(e), true))}><ImageIcon size={22} />{t('ছবি পাঠান', 'Send picture')}</Btn>}
        {fresh && <Btn look="main" autoFocus onClick={onClose}><Tick size={22} />{t('নতুন বিল', 'New bill')}</Btn>}
    </>}>
        {fresh && <div className="sum-big"><span>{t('ফেরত দিন', 'Change')}</span><b>{taka(change ?? 0)}</b></div>}
        <div className="paper" ref={paper} style={{ minHeight: 220 }} />
        <div className="row"><span className="soft grow">{t('অফিস প্রিন্টারে', 'On an office printer')}</span>{(['A4', 'A5'] as const).map((s) => <Btn key={s} onClick={() => void printInvoice(receipt, s, shop.settings.receipt_footer, note)}>{s}</Btn>)}{receipt.vat != null && <Btn onClick={() => void printMushak(receipt)}>{t('মূসক-৬.৩', 'Mushak-6.3')}</Btn>}</div>
    </Box>;
}

// ------------------------------------------------------------------ camera

export function Camera({ onCode, onClose }: { onCode: (code: string) => boolean; onClose: () => void }) {
    const video = useRef<HTMLVideoElement>(null);
    const [error, setError] = useState('');
    const [last, setLast] = useState('');
    useEffect(() => {
        let stop = () => {};
        let over = false;
        let before = { code: '', at: 0 };
        scanWith(video.current!, (code) => {
            if (code === before.code && Date.now() - before.at < 1800) return;   // the same packet is still in view
            before = { code, at: Date.now() };
            navigator.vibrate?.(60);
            setLast(onCode(code) ? t('যোগ হয়েছে', 'Added') : t(`পাওয়া যায়নি: ${code}`, `Not found: ${code}`));
        }).then((s) => { if (over) s(); else stop = s; }, () => setError(t('ক্যামেরা চালু হয়নি। ব্রাউজারে ক্যামেরার অনুমতি দিন।', 'The camera did not start. Allow it in the browser.')));
        return () => { over = true; stop(); };
    }, []); // eslint-disable-line
    return <Box title={t('বারকোড ধরুন', 'Point at the barcode')} onClose={onClose}>
        {error ? <p className="note bad">{error}</p> : <div className="videobox"><video ref={video} muted playsInline /><i /></div>}
        <p aria-live="polite"><b>{last}</b></p>
    </Box>;
}
