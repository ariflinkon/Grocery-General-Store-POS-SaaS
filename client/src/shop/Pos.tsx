import { kindName } from '../lib/kinds';
import { Barcode, CaretLeft, ClockCounterClockwise, Gift, MagnifyingGlass, Minus, Pause, Plus, ShoppingCartSimple, User, X } from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { amountOf, clock, digits, latin, qtyOf, taka } from '../domain/format';
import { findCode, mainUnit, overCap, priceFor, search } from '../domain/scan';
import { t } from '../lib/i18n';
import { addToCart, discountBp, editLine, freeToAdd, hold, isMember, resume, setTier, sums } from '../lib/sell';
import { can, get, set, setCart, store, useApp, usePending } from '../lib/store';
import { sync } from '../lib/sync';
import type { Product, Receipt, Unit } from '../lib/types';
import { Bad, Box, Btn, Empty, Field, go, Money, NumberBox, Pick, say, Text, Wait } from '../ui/kit';
import { Camera, ChooseCustomer, EditLine, HowMuch, Pay, ReceiptBox } from './dialogs';

type Open = null | { what: 'pay' | 'customer' | 'customer-then-pay' | 'discount' | 'camera' | 'held' } | { what: 'howmuch'; product: Product; unit?: Unit } | { what: 'line'; key: string } | { what: 'done'; receipt: Receipt; change: number };

export function Pos() {
    const products = useApp((s) => s.products);
    const loaded = useApp((s) => s.loaded);
    const failed = useApp((s) => s.failed);
    const sales = useApp((s) => s.sales);
    const categories = useApp((s) => s.categories);
    const cart = useApp((s) => s.cart);
    const customers = useApp((s) => s.customers);
    useApp((s) => s.offers);        // a new offer changes the sums
    const held = useApp((s) => s.held);
    const shop = useApp((s) => s.me!.shop);
    const pending = usePending();
    const [q, setQ] = useState('');
    const [cat, setCat] = useState<string | null>(null);
    const [at, setAt] = useState(0);
    const [open, setOpen] = useState<Open>(null);
    const [memo, setMemo] = useState(false);     // the bill on a phone
    const box = useRef<HTMLInputElement>(null);

    // Without a search: what this counter sells most, then by name.
    const shown = useMemo(() => {
        if (q.trim()) return search(products, q, 60);
        const count = new Map<number, number>();
        for (const s of sales) for (const i of s.payload.items) count.set(i.product_id, (count.get(i.product_id) ?? 0) + 1);
        return products.filter((p) => p.active && (!cat || p.category === cat)).sort((a, b) => (count.get(b.id) ?? 0) - (count.get(a.id) ?? 0) || a.name_bn.localeCompare(b.name_bn, 'bn')).slice(0, 200);
    }, [q, cat, products, sales]);
    useEffect(() => setAt(0), [q, cat]);

    const back = () => { setOpen(null); if (matchMedia('(min-width: 821px)').matches) setTimeout(() => box.current?.focus(), 0); };
    const pick = (product: Product, unit?: Unit) => {
        const u = unit ?? mainUnit(product);
        if (!priceFor(u, cart.tier)) {
            if (can('products')) { say(t('আগে দাম বসান।', 'Set a price first.'), true); go(`goods/${product.id}`); } else say(t('এই মালের দাম বসানো নেই। মালিককে বলুন।', 'This item has no price yet. Tell the owner.'), true);
            return;
        }
        if (product.base !== 'pc' && !unit) { setOpen({ what: 'howmuch', product }); return; }
        addToCart({ product, unit: u });
        setQ('');
    };
    const choose = (customer: typeof cart.customer) => {
        setCart({ ...get().cart, customer });
        const known = get().customers.find((c) => c.uuid === customer?.uuid);
        if (known && known.tier !== get().cart.tier && shop.plan?.features.wholesale) setTier(known.tier);
    };
    const code = (raw: string): boolean => {
        const typed = latin(raw.trim());
        const found = findCode(typed, products, shop.settings);
        const card = found ? undefined : customers.find((c) => c.member_no === typed);
        if (card) { choose({ uuid: card.uuid, name: card.name, phone: card.phone }); say(t(`${card.name}-এর কার্ড`, `Card of ${card.name}`)); return true; }
        if (!found) return false;
        if (found.qty === undefined) pick(found.product, found.product.base === 'pc' ? found.unit : found.unit.factor > 1000 ? found.unit : undefined);
        else if (!priceFor(found.unit, cart.tier)) pick(found.product);
        else addToCart(found);
        return true;
    };

    const keys = useRef<(e: KeyboardEvent) => void>(() => {});
    const typed = useRef({ text: '', at: 0 });
    keys.current = (e) => {
        if (open) return;
        const act: Record<string, () => void> = {
            F2: () => box.current?.focus(), F3: () => setOpen({ what: 'customer' }), F4: () => cart.lines.length && setOpen({ what: 'discount' }), F8: () => cart.lines.length && void hold(), F9: () => cart.lines.length && tryPay(),
        };
        if (act[e.key]) { e.preventDefault(); act[e.key](); return; }
        // A scanner types very fast and ends with Enter, also when no box has the cursor.
        if (e.target instanceof HTMLInputElement) return;
        if (e.key === 'Enter') { if (typed.current.text.length >= 6 && !code(typed.current.text)) say(t(`বারকোড পাওয়া যায়নি: ${typed.current.text}`, `Barcode not found: ${typed.current.text}`), true); typed.current.text = ''; return; }
        if (e.key.length === 1) { typed.current = { text: (e.timeStamp - typed.current.at < 60 ? typed.current.text : '') + e.key, at: e.timeStamp }; }
    };
    useEffect(() => { const f = (e: KeyboardEvent) => keys.current(e); addEventListener('keydown', f); return () => removeEventListener('keydown', f); }, []);

    const b = sums(cart);
    const offered = b.offers.reduce((a, o) => a + o.off, 0);
    const free = freeToAdd(cart, b.offers);
    const buyer = customers.find((c) => c.uuid === cart.customer?.uuid);
    const limit = get().me!.user.discount_limit_bp;
    const blocked = !can('approve') && discountBp(cart) > limit;
    const ended = !shop.writable || (!!shop.access_until && Date.parse(shop.access_until) < Date.now());
    const tryPay = () => {
        if (ended) return say(t('প্যাকেজের মেয়াদ শেষ, নতুন বিল করা যাবে না।', 'The package has ended, so no new bills.'), true);
        if (blocked) return say(t(`আপনি সর্বোচ্চ ${digits(limit / 100)}% ছাড় দিতে পারেন। বেশি দিতে ম্যানেজারকে ডাকুন।`, `You can give up to ${limit / 100}% off. Call the manager for more.`), true);
        if (cart.lines.some((l) => l.qty <= 0 || (l.price === 0 && !can('approve')))) return;
        setOpen({ what: 'pay' });
    };
    const enter = () => {
        if (!q.trim()) { if (cart.lines.length) tryPay(); return; }
        if (code(q)) { setQ(''); return; }
        const p = shown[at];
        if (p) pick(p); else say(t('এই নামে বা কোডে কিছু পাওয়া যায়নি।', 'Nothing by this name or code.'), true);
    };
    const line = open?.what === 'line' ? cart.lines.find((l) => l.key === open.key) : null;

    if (!loaded) return failed ? <div className="sheet-page slim"><Bad text={failed} again={() => void sync()} /></div> : <Wait />;
    return <div className="pos">
        <section className="goods" aria-label={t('মালপত্র', 'Goods')}>
            <div className="find">
                <div className="search"><MagnifyingGlass size={22} />
                    <input ref={box} className="input" autoFocus={matchMedia('(min-width: 821px)').matches} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('নাম, শর্টকোড বা বারকোড', 'Name, short code or barcode')} aria-label={t('মাল খুঁজুন', 'Find goods')} autoComplete="off" enterKeyHint="search"
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') { e.preventDefault(); enter(); } else if (e.key === 'ArrowDown') { e.preventDefault(); setAt(Math.min(at + 1, shown.length - 1)); } else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(at - 1, 0)); } else if (e.key === 'Escape') setQ('');
                        }} />
                    {q ? null : <kbd className="no-phone">F2</kbd>}
                </div>
                <Btn onClick={() => setOpen({ what: 'camera' })} aria-label={t('ক্যামেরায় স্ক্যান', 'Scan with the camera')} style={{ minHeight: 50 }}><Barcode size={26} /></Btn>
            </div>
            <div className="cats">{!q && <><button type="button" aria-pressed={!cat} onClick={() => setCat(null)}>{t('সব', 'All')}</button>{categories.map((c) => <button type="button" key={c} aria-pressed={cat === c} onClick={() => setCat(c)}>{kindName(c)}</button>)}</>}</div>
            <div className="shelf">
                {shown.map((p, i) => <Good key={p.id} p={p} on={!!q && i === at} stock={p.stock - (pending.stock.get(p.id) ?? 0)} wholesale={cart.tier === 'wholesale'} pick={pick} />)}
                {!shown.length && (products.length ? <Empty icon={<MagnifyingGlass size={40} />} title={t('কিছু পাওয়া যায়নি', 'Nothing found')}><p>{t('বানান বদলে বা ইংরেজিতে লিখে দেখুন।', 'Try another spelling, or English.')}</p></Empty>
                    : <Empty icon={<ShoppingCartSimple size={40} />} title={t('এখনো কোনো মাল যোগ হয়নি', 'No goods yet')}>{can('products') && <Btn look="main" onClick={() => go('goods/ready')}>{t('রেডি তালিকা থেকে নিন', 'Pick from the ready list')}</Btn>}</Empty>)}
            </div>
        </section>

        {cart.lines.length > 0 && <button type="button" className="sumbar" onClick={() => setMemo(true)}><ShoppingCartSimple size={24} weight="fill" /><span className="grow">{t(`${digits(cart.lines.length)} রকম মাল`, `${cart.lines.length} items`)}</span><b>{taka(b.total)}</b></button>}

        <section className={`memo ${memo ? 'open' : ''}`} aria-label={t('বিল', 'Bill')}>
            <header>
                <button type="button" className="icon only-phone" onClick={() => setMemo(false)} aria-label={t('ফিরুন', 'Back')}><CaretLeft size={24} /></button>
                <button type="button" className="btn bare grow" style={{ justifyContent: 'flex-start', minWidth: 0 }} onClick={() => setOpen({ what: 'customer' })}><User size={20} /><span className="cut">{cart.customer?.name ?? t('কাস্টমার দিন', 'Add a customer')}</span>{isMember(buyer) && <span className="tag">{t('মেম্বার', 'Member')}</span>}<kbd className="no-phone">F3</kbd></button>
                {cart.customer && <button type="button" className="icon" onClick={() => setCart({ ...cart, customer: null })} aria-label={t('কাস্টমার বাদ', 'Remove the customer')}><X size={18} /></button>}
                {shop.plan?.features.wholesale && <Pick value={cart.tier} options={[['retail', t('খুচরা', 'Retail')], ['wholesale', t('পাইকারি', 'Wholesale')]]} onValue={setTier} />}
            </header>
            <div className="lines">
                {!cart.lines.length && <Empty title={t('বিল খালি', 'The bill is empty')}><p>{t('বাঁ পাশ থেকে মাল বাছুন বা বারকোড স্ক্যান করুন।', 'Pick goods on the left or scan a barcode.')}</p>{held.length > 0 && <Btn onClick={() => setOpen({ what: 'held' })}><ClockCounterClockwise size={20} />{t(`ধরে রাখা বিল (${digits(held.length)})`, `Held bills (${held.length})`)}</Btn>}</Empty>}
                {cart.lines.map((l, i) => {
                    const p = products.find((x) => x.id === l.product_id);
                    const cap = p && overCap(p.units.find((u) => u.id === l.unit_id) ?? mainUnit(p), l.price);
                    const left = p ? p.stock - (pending.stock.get(p.id) ?? 0) : 0;
                    return <div className="line" key={l.key}>
                        <button type="button" className="name cut" onClick={() => setOpen({ what: 'line', key: l.key })}>{l.name_bn}</button><span className="sum">{taka(b.lines[i].total)}</span>
                        <div className="sub">
                            {l.base === 'pc' ? <span className="step"><button type="button" aria-label={t('কমান', 'Less')} onClick={() => (l.qty > l.factor ? editLine(l.key, { qty: l.qty - l.factor }) : setCart({ ...cart, lines: cart.lines.filter((x) => x !== l) }))}><Minus size={16} /></button><button type="button" className="qtybtn" style={{ border: 0, width: 'auto', background: 'none' }} onClick={() => setOpen({ what: 'line', key: l.key })}>{digits(l.qty / l.factor)}</button><button type="button" aria-label={t('বাড়ান', 'More')} onClick={() => editLine(l.key, { qty: l.qty + l.factor })}><Plus size={16} /></button></span>
                                : <button type="button" className="qtybtn" onClick={() => setOpen({ what: 'line', key: l.key })}>{qtyOf(l)}</button>}
                            <span>× {taka(l.price)}{l.base !== 'pc' || l.factor > 1 ? `/${t(l.unit_bn, l.unit_en)}` : ''}</span>
                            {l.discount > 0 && <span className="tag warn">{t('ছাড়', 'Off')} {taka(l.discount)}</span>}
                            {b.offers[i].off > 0 && <span className="tag">{t('অফার', 'Offer')} {taka(b.offers[i].off)}</span>}
                            {cap && <span className="tag bad">{t('সর্বোচ্চ', 'Max')} {taka(cap)}</span>}
                            {p && l.qty > left && <span className="tag warn">{t('স্টকে', 'In stock')} {amountOf(Math.max(left, 0), l.base)}</span>}
                        </div>
                    </div>;
                })}
            </div>
            <div className="total">
                {free && <button type="button" className="note row free" onClick={() => addToCart({ product: free.product, unit: mainUnit(free.product), qty: free.qty })}><Gift size={22} /><span className="grow">{t(`${free.product.name_bn} ${amountOf(free.qty, free.product.base)} ফ্রি পাবেন`, `${free.product.name_en ?? free.product.name_bn} ${amountOf(free.qty, free.product.base)} is free`)}</span><b>{t('যোগ করুন', 'Add')}</b></button>}
                {offered > 0 && <div className="sumrow"><span>{t('অফারে কমেছে', 'Saved by offers')}</span><span>{taka(offered)}</span></div>}
                <div className="sumrow"><button type="button" disabled={!cart.lines.length} onClick={() => setOpen({ what: 'discount' })}>{t('ছাড়', 'Discount')} <kbd className="no-phone">F4</kbd></button><span className={blocked ? 'red' : ''}>{cart.discount ? taka(-cart.discount) : '—'}</span></div>
                {b.rounding !== 0 && <div className="sumrow"><span>{t('রাউন্ডিং', 'Rounding')}</span><span>{taka(b.rounding)}</span></div>}
                {cart.exchange && <div className="sumrow"><span>{t('বদলের জমা', 'From the exchange')}</span><span>{taka(-Math.min(cart.exchange.amount, b.total))}</span></div>}
                <div className="all"><span>{t('মোট', 'Total')}</span><b>{taka(b.total)}</b></div>
                <div className="acts"><Btn big disabled={!cart.lines.length} onClick={() => { void hold(); setMemo(false); }}><Pause size={20} />{t('ধরে রাখুন', 'Hold')}<kbd className="no-phone">F8</kbd></Btn><Btn big look="go" disabled={!cart.lines.length} onClick={tryPay}>{t('টাকা নিন', 'Pay')}<kbd className="no-phone">F9</kbd></Btn></div>
                {held.length > 0 && cart.lines.length > 0 && <Btn look="bare" onClick={() => setOpen({ what: 'held' })}><ClockCounterClockwise size={18} />{t(`ধরে রাখা বিল (${digits(held.length)})`, `Held bills (${held.length})`)}</Btn>}
            </div>
        </section>

        {open?.what === 'howmuch' && <HowMuch product={open.product} start={open.unit} tier={cart.tier} onClose={back} onDone={(unit, qty, amount) => { addToCart({ product: open.product, unit, qty, amount: amount ?? undefined }); setQ(''); back(); }} />}
        {line && <EditLine line={line} onClose={back} onSave={(c) => editLine(line.key, c)} onRemove={() => setCart({ ...cart, lines: cart.lines.filter((l) => l !== line) })} />}
        {(open?.what === 'pay' || open?.what === 'customer-then-pay') && <Pay onClose={back} onCustomer={() => setOpen({ what: 'customer-then-pay' })} onDone={(receipt, change) => { setMemo(false); setOpen({ what: 'done', receipt, change }); }} />}
        {(open?.what === 'customer' || open?.what === 'customer-then-pay') && <ChooseCustomer onClose={() => (open.what === 'customer-then-pay' ? setOpen({ what: 'pay' }) : back())} onDone={(customer) => {
            choose(customer);
            if (open.what === 'customer-then-pay') setOpen({ what: 'pay' }); else back();
        }} />}
        {open?.what === 'done' && <ReceiptBox fresh receipt={open.receipt} change={open.change} onClose={back} />}
        {open?.what === 'discount' && <Discount onClose={back} />}
        {open?.what === 'camera' && <Camera onClose={back} onCode={code} />}
        {open?.what === 'held' && <Held onClose={back} />}
    </div>;
}

function Good({ p, on, stock, wholesale, pick }: { p: Product; on: boolean; stock: number; wholesale: boolean; pick: (p: Product, u?: Unit) => void }) {
    const u = mainUnit(p);
    const price = priceFor(u, wholesale ? 'wholesale' : 'retail');
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => { if (on) ref.current?.scrollIntoView({ block: 'nearest' }); }, [on]);
    const others = p.base === 'pc' ? p.units.filter((x) => x !== u && priceFor(x, wholesale ? 'wholesale' : 'retail')) : [];
    return <div className={`good ${on ? 'on' : ''}`} ref={ref} role="button" tabIndex={-1} onClick={() => pick(p)}>
        <div className="name cut"><b>{t(p.name_bn, p.name_en ?? p.name_bn)}</b>{others.length > 0 && <span className="units">{others.map((x) => <button type="button" key={x.id} onClick={(e) => { e.stopPropagation(); pick(p, x); }}>{t(x.name_bn, x.name_en)} {taka(priceFor(x, wholesale ? 'wholesale' : 'retail')!)}</button>)}</span>}</div>
        <span className={`stock ${stock <= 0 ? 'red' : ''}`}>{stock <= 0 ? t('স্টক নেই', 'None left') : amountOf(stock, p.base)}</span>
        <span className="price">{price ? taka(price) : <span className="tag warn">{t('দাম নেই', 'No price')}</span>}{price && (p.base !== 'pc' || u.factor > 1) ? <small>/{t(u.name_bn, u.name_en)}</small> : null}</span>
    </div>;
}

function Discount({ onClose }: { onClose: () => void }) {
    const cart = useApp((s) => s.cart);
    const b = sums({ ...cart, discount: 0 }, 0);
    const [way, setWay] = useState<'taka' | 'percent'>('taka');
    const [v, setV] = useState<number | null>(cart.discount || null);
    const off = way === 'taka' ? v ?? 0 : Math.round((b.subtotal * (v ?? 0)) / 10000);
    const save = () => { if (off <= b.subtotal) { setCart({ ...cart, discount: off }); onClose(); } };
    return <Box title={t('পুরো বিলে ছাড়', 'Discount on the bill')} onClose={onClose} foot={<Btn look="main" big onClick={save} disabled={off > b.subtotal}>{t('ছাড় দিন', 'Give')} {taka(off)}</Btn>}>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); save(); }}>
            <Pick value={way} options={[['taka', t('টাকা', 'Taka')], ['percent', '%']]} onValue={(w) => { setWay(w); setV(null); }} />
            <Field label={t('কত ছাড়', 'How much')}>{way === 'taka' ? <Money key="t" autoFocus className="huge" value={v} onValue={setV} /> : <NumberBox key="p" autoFocus className="huge" places={2} unit="%" value={v} onValue={setV} />}</Field>
            {!can('approve') && <p className="soft">{t(`আপনি সর্বোচ্চ ${digits(get().me!.user.discount_limit_bp / 100)}% দিতে পারেন।`, `Your limit is ${get().me!.user.discount_limit_bp / 100}%.`)}</p>}
            <button hidden />
        </form>
    </Box>;
}

function Held({ onClose }: { onClose: () => void }) {
    const held = useApp((s) => s.held);
    const [q, setQ] = useState('');
    return <Box title={t('ধরে রাখা বিল', 'Held bills')} onClose={onClose}>
        {held.length > 6 && <Text value={q} onValue={setQ} placeholder={t('কাস্টমার বা মালের নাম', 'Customer or goods')} />}
        <div style={{ margin: '0 -18px -18px' }}><table className="list"><tbody>{[...held].reverse().filter((h) => !q || (h.cart.customer?.name + h.cart.lines.map((l) => l.name_bn).join()).includes(q)).map((h) => <tr key={h.id} className="tap" onClick={() => { void resume(h.id); onClose(); }}>
            <td><b>{h.cart.customer?.name ?? clock(new Date(h.at).toISOString())}</b><div className="soft small cut" style={{ maxWidth: 260 }}>{h.cart.lines.map((l) => l.name_bn).join(', ')}</div></td>
            <td className="num money">{taka(h.total)}</td>
            <td style={{ width: 50 }}><button type="button" className="icon" aria-label={t('মুছুন', 'Delete')} onClick={(e) => { e.stopPropagation(); void store().dropHeld(h.id); set({ held: get().held.filter((x) => x.id !== h.id) }); }}><X size={18} /></button></td>
        </tr>)}</tbody></table>{!held.length && <Empty title={t('কোনো বিল ধরে রাখা নেই', 'No held bills')} />}</div>
    </Box>;
}
