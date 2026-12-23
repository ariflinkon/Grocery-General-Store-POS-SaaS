import { kindName } from '../lib/kinds';
import { Barcode as Bars, ListChecks, Package, PencilSimple, Plus, Printer, Tag, Trash } from '@phosphor-icons/react';
import { useMemo, useState } from 'react';
import { amountOf, baseName, type Base, dateOf, digits, plain, taka, todayYmd } from '../domain/format';
import { overCap, search } from '../domain/scan';
import { t } from '../lib/i18n';
import { ownBarcode, printLabels, printPriceList, type Sheet } from '../lib/prints';
import { api, can, get, useApp, usePending } from '../lib/store';
import { sync } from '../lib/sync';
import type { Product, Unit } from '../lib/types';
import { Box, Btn, Check, DateBox, Empty, Field, go, Loaded, Money, NumberBox, Pick, say, Text, useBusy, useLoad } from '../ui/kit';
import { Camera } from './dialogs';
import { nameOf, QtyBox, SaveBar } from './parts';

export function Goods({ id }: { id?: string }) {
    if (id === 'ready' && can('products')) return <Ready />;
    if (id === 'prices') return <Prices />;
    if (id === 'new' && can('products')) return <Edit key="new" />;
    if (id && can('products')) return <Existing id={+id} />;
    return <List />;
}

function List() {
    const products = useApp((s) => s.products);
    const categories = useApp((s) => s.categories);
    const { stock } = usePending();
    const [q, setQ] = useState('');
    const [cat, setCat] = useState('');
    const [off, setOff] = useState(false);
    const edit = can('products');
    const hidden = products.filter((p) => !p.active).length;
    const rows = useMemo(() => (off ? products.filter((p) => !p.active) : q.trim() ? search(products, q, 300) : products.filter((p) => p.active && (!cat || p.category === cat)).sort((a, b) => a.name_bn.localeCompare(b.name_bn, 'bn'))), [products, q, cat, off]);
    const unpriced = products.filter((p) => p.active && !p.units.some((u) => u.retail)).length;
    return <div className="sheet-page">
        <div className="head"><h1 className="grow">{t('মালপত্র', 'Goods')} <span className="soft small">{digits(products.length - hidden)}</span></h1>
            <Btn onClick={() => go('goods/prices')}><Tag size={20} />{edit ? t('আজকের দাম', 'Prices today') : t('মূল্যতালিকা', 'Price list')}</Btn>
            {edit && <><Btn onClick={() => go('goods/ready')}><ListChecks size={20} />{t('রেডি তালিকা', 'Ready list')}</Btn><Btn look="main" onClick={() => go('goods/new')}><Plus size={20} />{t('নতুন মাল', 'New item')}</Btn></>}</div>
        {products.length > 0 && <div className="row wrap"><div className="grow" style={{ minWidth: 220 }}><Text type="search" value={q} onValue={setQ} placeholder={t('নাম বা শর্টকোড', 'Name or short code')} /></div>
            <select className="input" style={{ width: 'auto', maxWidth: 200 }} value={cat} onChange={(e) => setCat(e.target.value)} aria-label={t('ধরন', 'Category')}><option value="">{t('সব ধরন', 'All kinds')}</option>{categories.map((c) => <option key={c} value={c}>{kindName(c)}</option>)}</select>
            {edit && hidden > 0 && <Check on={off} onValue={setOff}>{t(`বন্ধ রাখা ${digits(hidden)}টি`, `${hidden} switched off`)}</Check>}</div>}
        {edit && unpriced > 0 && !off && <p className="note">{t(`${digits(unpriced)}টি মালের দাম বসানো হয়নি। `, `${unpriced} items have no price. `)}<a href="#/goods/prices">{t('দাম বসান', 'Set prices')}</a></p>}
        {rows.length ? <div className="panel scroll"><table className="list"><thead><tr><th>{t('মাল', 'Item')}</th><th className="no-phone">{t('ধরন', 'Kind')}</th><th className="num">{t('স্টক', 'Stock')}</th><th className="num">{t('দাম', 'Price')}</th></tr></thead>
            <tbody>{rows.slice(0, 300).map((p) => { const u = p.units.find((x) => x.is_default) ?? p.units[0]; const left = p.stock - (stock.get(p.id) ?? 0); return <tr key={p.id} className={edit ? 'tap' : ''} onClick={() => edit && go(`goods/${p.id}`)}>
                <td>{edit ? <a href={`#/goods/${p.id}`} style={{ color: 'inherit', textDecoration: 'none' }}><b>{nameOf(p)}</b></a> : <b>{nameOf(p)}</b>} {p.shortcode && <span className="soft small">{p.shortcode}</span>}</td><td className="soft no-phone">{kindName(p.category)}</td>
                <td className={`num ${left <= 0 || left <= p.low_stock ? 'red' : ''}`}>{amountOf(left, p.base)}</td><td className="num"><span className="money">{u?.retail ? taka(u.retail) : <span className="soft">—</span>}</span> <span className="soft small">/{u && t(u.name_bn, u.name_en)}</span></td></tr>; })}</tbody></table>
            {rows.length > 300 && <p className="soft small" style={{ padding: 12 }}>{t('আরও আছে, নাম লিখে খুঁজুন।', 'There are more. Search by name.')}</p>}</div>
            : <Empty icon={<Package size={42} />} title={products.length ? t('এমন কিছু নেই', 'Nothing like this') : t('দোকানে এখনো কোনো মাল তোলা হয়নি', 'No goods yet')}>{!products.length && edit && <><p>{t('চাল, ডাল, তেল, সাবানের মতো সাধারণ মাল তালিকা থেকে বেছে নিলে লিখতে হবে না।', 'Pick common goods from the ready list instead of typing them.')}</p><Btn look="go" big onClick={() => go('goods/ready')}>{t('রেডি তালিকা থেকে নিন', 'Choose from the ready list')}</Btn></>}</Empty>}
    </div>;
}

// ------------------------------------------------------------------ the ready list

function Ready() {
    const list = useLoad(() => api<{ items: { bn: string; en: string; cat: string }[]; have: string[] }>('GET', 'products/ready'), []);
    const [on, setOn] = useState<Set<string>>(new Set());
    const [busy, run] = useBusy();
    const add = () => run(async () => {
        const r = await api<{ added: number }>('POST', 'products/ready', { names: [...on] });
        await sync();
        say(t(`${digits(r.added)}টি মাল যোগ হয়েছে। এখন দাম বসান।`, `${r.added} items added. Now set the prices.`));
        go('goods/prices');
    });
    return <div className="sheet-page"><a href="#/goods">{t('← মালপত্র', '← Goods')}</a><h1>{t('কোন মালগুলো রাখেন?', 'Which of these do you sell?')}</h1>
        <p className="soft">{t('টিক দিন। দাম আপনি নিজে বসাবেন।', 'Tick them. You set the prices yourself.')}</p>
        <Loaded of={list}>{(d) => { const have = new Set(d.have); const cats = [...new Set(d.items.map((i) => i.cat))]; return <>{cats.map((c) => { const rows = d.items.filter((i) => i.cat === c); const free = rows.filter((i) => !have.has(i.bn)); const full = free.length > 0 && free.every((i) => on.has(i.bn)); return <section className="panel" key={c}>
            <header><h2 className="grow">{c}</h2>{free.length > 0 && <Btn look="bare" onClick={() => { const n = new Set(on); free.forEach((i) => (full ? n.delete(i.bn) : n.add(i.bn))); setOn(n); }}>{full ? t('সব বাদ', 'None') : t('সব নিন', 'All')}</Btn>}</header>
            <div className="ticks">{rows.map((i) => (have.has(i.bn) ? <span key={i.bn} className="soft">✓ {t(i.bn, i.en)}</span> : <Check key={i.bn} on={on.has(i.bn)} onValue={(v) => { const n = new Set(on); if (v) n.add(i.bn); else n.delete(i.bn); setOn(n); }}>{t(i.bn, i.en)}</Check>))}</div></section>; })}</>; }}</Loaded>
        <SaveBar busy={busy} disabled={!on.size} onSave={add}>{on.size ? t(`${digits(on.size)}টি মাল দোকানে তুলুন`, `Add ${on.size} items`) : t('মাল বাছুন', 'Choose items')}</SaveBar>
    </div>;
}

// ------------------------------------------------------------------ today's prices

function Prices() {
    const products = useApp((s) => s.products);
    const shop = useApp((s) => s.me!.shop);
    const edit = can('products');
    const [only, setOnly] = useState<'list' | 'empty' | 'all'>(() => (get().products.some((p) => p.active && p.on_price_list && p.units.some((u) => u.is_default && u.retail)) ? 'list' : edit ? 'empty' : 'list'));
    const [next, setNext] = useState<Record<number, number | null>>({});
    const [busy, run] = useBusy();
    const main = (p: Product) => p.units.find((u) => u.is_default) ?? p.units[0];
    const all = products.filter((p) => p.active);
    // The list does not lose a row while its price is being typed: "no price yet" looks at the saved price.
    const rows = all.filter((p) => (only === 'list' ? p.on_price_list : only === 'empty' ? !main(p).retail : true)).sort((a, b) => (a.category ?? '').localeCompare(b.category ?? '', 'bn') || a.name_bn.localeCompare(b.name_bn, 'bn'));
    const changed = rows.filter((p) => next[main(p).id] && next[main(p).id] !== main(p).retail);
    const save = () => run(async () => {
        for (let i = 0; i < changed.length; i += 400) await api('POST', 'products/prices', { prices: changed.slice(i, i + 400).map((p) => ({ unit_id: main(p).id, retail: next[main(p).id] })) });
        await sync();
        setNext({});
        say(t('নতুন দাম বসেছে।', 'The new prices are set.'));
    });
    const priced = all.filter((p) => p.on_price_list && main(p).retail);
    return <div className="sheet-page slim"><a href="#/goods">{t('← মালপত্র', '← Goods')}</a>
        <div className="head"><div className="grow"><h1>{t('আজকের দাম', 'Prices today')}</h1><span className="soft">{dateOf(todayYmd())}</span></div><Btn disabled={!priced.length || changed.length > 0} onClick={() => void printPriceList(shop, priced)}><Printer size={20} />{t('মূল্যতালিকা প্রিন্ট', 'Print the price list')}</Btn></div>
        {edit && <Pick value={only} onValue={setOnly} options={[['list', t('তালিকার মাল', 'On the list')], ['empty', t('দাম নেই', 'No price')], ['all', t('সব মাল', 'All')]]} />}
        {rows.length ? <div className="panel"><table className="list"><tbody>{rows.map((p, i) => { const u = main(p); const v = next[u.id] === undefined ? u.retail : next[u.id]; const cap = v ? overCap(u, v) : null; return <tr key={p.id}><td><b>{nameOf(p)}</b><div className="soft small">{t(u.name_bn, u.name_en)}{cap !== null && <span className="red"> · {t(`নির্ধারিত দাম ${taka(cap)}`, `Fixed price ${taka(cap)}`)}</span>}</div></td>
            <td style={{ width: 150 }}>{edit ? <Money value={v ?? null} onValue={(n) => setNext({ ...next, [u.id]: n })} aria-label={p.name_bn} data-row={i} onKeyDown={(e) => { if (e.key === 'Enter') document.querySelector<HTMLInputElement>(`[data-row="${i + 1}"]`)?.focus(); }} /> : <div className="num money">{u.retail ? taka(u.retail) : '—'}</div>}</td></tr>; })}</tbody></table></div>
            : <Empty icon={<Tag size={40} />} title={only === 'empty' ? t('সব মালের দাম বসানো আছে', 'Every item has a price') : t('মূল্যতালিকায় কোনো মাল নেই', 'Nothing is on the price list')}>{only === 'list' && edit && <p>{t('মালের পাতায় “দৈনিক মূল্যতালিকায় থাকবে” টিক দিন।', 'Tick “On the daily price list” on the page of an item.')}</p>}</Empty>}
        {edit && changed.length > 0 && <SaveBar busy={busy} onSave={save}>{t(`${digits(changed.length)}টি দাম রাখুন`, `Save ${changed.length} prices`)}</SaveBar>}
    </div>;
}

// ------------------------------------------------------------------ one item

function Existing({ id }: { id: number }) {
    const product = useApp((s) => s.products.find((p) => p.id === id));
    return product ? <Edit key={id} product={product} /> : <div className="sheet-page"><Empty title={t('এই মালটি পাওয়া যায়নি', 'This item was not found')}><Btn onClick={() => go('goods')}>{t('মালপত্রে ফিরুন', 'Back to goods')}</Btn></Empty></div>;
}

type Draft = Omit<Unit, 'id'> & { id?: number; key: number };
let keys = 0;
const blank = (name_bn = '', name_en = '', factor = 0, is_default = false): Draft => ({ key: ++keys, name_bn, name_en, factor, retail: null, wholesale: null, mrp: null, gov_price: null, is_default, barcodes: [] });
const FIRST: Record<Base, () => Draft> = { g: () => blank('কেজি', 'kg', 1000, true), ml: () => blank('লিটার', 'litre', 1000, true), pc: () => blank('পিস', 'pc', 1, true) };
const PRESETS: Record<Base, [string, string, number][]> = {
    g: [['বস্তা (৫০ কেজি)', 'sack (50 kg)', 50000], ['বস্তা (২৫ কেজি)', 'sack (25 kg)', 25000], ['১০০ গ্রাম', '100 g', 100]], ml: [['৫ লিটার', '5 litre', 5000], ['ড্রাম (২০০ লিটার)', 'drum (200 litre)', 200000]],
    pc: [['হালি', 'four', 4], ['ডজন', 'dozen', 12], ['পাতা (১০ পিস)', 'strip (10 pcs)', 10], ['কার্টন', 'carton', 24]],
};

function Edit({ product }: { product?: Product }) {
    const categories = useApp((s) => s.categories);
    const features = useApp((s) => s.me!.shop.plan?.features);
    const [uuid] = useState(() => crypto.randomUUID());
    const [v, set] = useState({ name_bn: product?.name_bn ?? '', name_en: product?.name_en ?? '', category: product?.category ?? '', shortcode: product?.shortcode ?? '', plu: product?.plu ?? null, low_stock: product?.low_stock || null, track_expiry: product?.track_expiry ?? false, on_price_list: product?.on_price_list ?? false, active: product?.active ?? true, vat_bp: product?.vat_bp ?? null });
    const vat = useApp((s) => s.me!.shop.settings);
    const [base, setBase] = useState<Base>(product?.base ?? 'pc');
    const [units, setUnits] = useState<Draft[]>(() => product?.units.map((u) => ({ ...u, barcodes: [...u.barcodes], key: ++keys })) ?? [FIRST.pc()]);
    const [open, setOpen] = useState<{ qty: number | null; cost: number | null; expiry: string }>({ qty: null, cost: null, expiry: '' });
    const [camera, setCamera] = useState<number | null>(null);
    const [labels, setLabels] = useState(false);
    const [busy, run] = useBusy();
    const change = (key: number, c: Partial<Draft>) => setUnits((all) => all.map((u) => (u.key === key ? { ...u, ...c } : c.is_default ? { ...u, is_default: false } : u)));
    const bad = !v.name_bn.trim() || units.some((u) => !u.name_bn.trim() || !u.factor) || (!product && !!open.qty && open.cost === null);
    const save = () => run(async () => {
        const body = { ...v, name_en: v.name_en || null, category: v.category || null, shortcode: v.shortcode || null, low_stock: v.low_stock ?? 0, units: units.map(({ key: _, ...u }) => ({ ...u, name_en: u.name_en || u.name_bn })),
            ...(product ? {} : { uuid, base, ...(open.qty ? { opening: { qty: open.qty, cost: open.cost, expiry: open.expiry || null } } : {}) }) };
        const r = await api<{ product: Product }>(product ? 'PUT' : 'POST', product ? `products/${product.id}` : 'products', body);
        await sync();
        say(t('রাখা হয়েছে।', 'Saved.'));
        go(product ? 'goods' : `goods/${r.product.id}`);
    });
    return <div className="sheet-page slim"><a href="#/goods">{t('← মালপত্র', '← Goods')}</a>
        <div className="head"><h1 className="grow">{product ? nameOf(product) : t('নতুন মাল', 'New item')}</h1>{product && features?.barcode_labels && <Btn disabled={!product.units.some((u) => u.barcodes.length)} title={t('আগে বারকোড দিয়ে রাখুন', 'Save a barcode first')} onClick={() => setLabels(true)}><Bars size={20} />{t('স্টিকার', 'Stickers')}</Btn>}</div>
        {product && <Batches product={product} />}
        <div className="panel pad stack">
            <Field label={t('বাংলা নাম', 'Bangla name')}><Text autoFocus={!product} value={v.name_bn} onValue={(name_bn) => set({ ...v, name_bn })} maxLength={160} /></Field>
            <div className="grid2"><Field label={t('ইংরেজি নাম', 'English name')}><Text value={v.name_en} onValue={(name_en) => set({ ...v, name_en })} maxLength={160} /></Field>
                <Field label={t('ধরন', 'Kind')}><Text list="cats" value={v.category} onValue={(category) => set({ ...v, category })} maxLength={80} /><datalist id="cats">{categories.map((c) => <option key={c} value={c} />)}</datalist></Field>
                <Field label={t('শর্টকোড', 'Short code')} hint={t('বিক্রির সময় এটি লিখলেই মাল আসবে', 'Type it while selling')}><Text value={v.shortcode} onValue={(shortcode) => set({ ...v, shortcode })} maxLength={20} /></Field>
                {base === 'pc' ? <span /> : <Field label={t('স্কেলের PLU নম্বর', 'PLU on the scale')} hint={t('লেবেল ছাপা স্কেল থাকলে', 'Only for label scales')}><NumberBox places={0} value={v.plu} onValue={(plu) => set({ ...v, plu })} /></Field>}</div>
            {!product && <Field label={t('কীভাবে বেচেন?', 'How is it sold?')}><Pick value={base} onValue={(b) => { setBase(b); setUnits([FIRST[b]()]); setOpen({ qty: null, cost: null, expiry: '' }); }} options={[['pc', t('গুনে (পিস)', 'By the piece')], ['g', t('মেপে (কেজি)', 'By weight (kg)')], ['ml', t('লিটারে', 'By litre')]]} /></Field>}
        </div>
        <section className="panel"><header><h2 className="grow">{t('মাপ ও দাম', 'Units and prices')}</h2></header>
            {units.map((u) => { const cap = u.retail ? overCap(u as Unit, u.retail) : null; const first = u.is_default && u.factor === (base === 'pc' ? 1 : 1000); return <div className="measure" key={u.key}>
                <div className="row"><Text aria-label={t('মাপের নাম', 'Name of the unit')} style={{ maxWidth: 190, fontWeight: 650 }} value={u.name_bn} onValue={(name_bn) => change(u.key, { name_bn, ...(u.id ? {} : { name_en: '' }) })} maxLength={40} placeholder={t('যেমন: কার্টন', 'For example: carton')} />
                    {first ? <span className="grow" /> : <><span>=</span><div style={{ width: 170 }} className="grow"><QtyBox base={base} aria-label={t('কতটুকু', 'How much')} value={u.factor || null} onValue={(f) => change(u.key, { factor: f ?? 0 })} /></div></>}
                    {units.length > 1 && !u.is_default && <button type="button" className="icon" aria-label={t('বাদ দিন', 'Remove')} onClick={() => setUnits(units.filter((x) => x.key !== u.key))}><Trash size={20} /></button>}</div>
                <div className="grid3"><Field label={t('খুচরা দাম', 'Retail')}><Money value={u.retail} onValue={(retail) => change(u.key, { retail })} /></Field>
                    {features?.wholesale && <Field label={t('পাইকারি দাম', 'Wholesale')}><Money value={u.wholesale} onValue={(wholesale) => change(u.key, { wholesale })} /></Field>}
                    <Field label={t('গায়ের দাম (MRP)', 'MRP')}><Money value={u.mrp} onValue={(mrp) => change(u.key, { mrp })} /></Field>
                    <Field label={t('সরকারি দাম', 'Government price')}><Money value={u.gov_price} onValue={(gov_price) => change(u.key, { gov_price })} /></Field></div>
                {cap !== null && <p className="red small">{t(`খুচরা দাম নির্ধারিত ${taka(cap)}-এর চেয়ে বেশি।`, `The retail price is above the fixed ${taka(cap)}.`)}</p>}
                <div className="row wrap">{u.barcodes.map((c) => <span className="tag" key={c}>{c} <button type="button" className="x" aria-label={t(`${c} বাদ দিন`, `Remove ${c}`)} onClick={() => change(u.key, { barcodes: u.barcodes.filter((x) => x !== c) })}>×</button></span>)}
                    <AddCode onAdd={(c) => change(u.key, { barcodes: [...new Set([...u.barcodes, c])] })} /><button type="button" className="icon" aria-label={t('ক্যামেরায় স্ক্যান', 'Scan with the camera')} onClick={() => setCamera(u.key)}><Bars size={24} /></button>
                    {!u.barcodes.length && <Btn look="bare" onClick={() => change(u.key, { barcodes: [ownBarcode(get().me!.shop.settings.scale_prefix)] })}>{t('নিজের বারকোড বানান', 'Make our own barcode')}</Btn>}</div>
                {units.length > 1 && <Check on={u.is_default} onValue={(on) => on && change(u.key, { is_default: true })}>{t('বিক্রির সময় আগে এই মাপ আসবে', 'Offer this unit first')}</Check>}
            </div>; })}
            <div className="measure"><div className="chips"><button type="button" onClick={() => setUnits([...units, blank()])}><Plus size={14} /> {t('আরেকটি মাপ', 'Another unit')}</button>{PRESETS[base].filter(([bn]) => !units.some((u) => u.name_bn === bn)).map(([bn, en, f]) => <button type="button" key={bn} onClick={() => setUnits([...units, blank(bn, en, f)])}>{t(bn, en)}</button>)}</div></div>
        </section>
        <div className="panel pad stack">
            <Field label={t('কত কমলে জানাব?', 'Warn when stock falls to')}><QtyBox base={base} value={v.low_stock} onValue={(low_stock) => set({ ...v, low_stock })} /></Field>
            {vat.vat && <Field label={t('VAT-এর হার', 'VAT rate')} hint={t(`খালি রাখলে দোকানের হার ${plain(vat.vat_bp, 2)}%। VAT না থাকলে ০ লিখুন।`, `Empty means the rate of the shop, ${plain(vat.vat_bp, 2)}%. Write 0 when there is none.`)}><NumberBox places={2} unit="%" value={v.vat_bp} onValue={(vat_bp) => set({ ...v, vat_bp })} /></Field>}
            <Check on={v.track_expiry} onValue={(track_expiry) => set({ ...v, track_expiry })}>{t('মেয়াদ দেখে রাখব', 'This item has an expiry date')}</Check>
            <Check on={v.on_price_list} onValue={(on_price_list) => set({ ...v, on_price_list })}>{t('দৈনিক মূল্যতালিকায় থাকবে', 'On the daily price list')}</Check>
            {product && <Check on={v.active} onValue={(active) => set({ ...v, active })}>{t('দোকানে বেচি', 'We sell this')}</Check>}
        </div>
        {!product && <div className="panel pad stack"><h2>{t('এখন দোকানে কত আছে?', 'How much is in the shop now?')}</h2><p className="soft small">{t('না জানলে খালি রাখুন, পরে “মাল তুলুন” থেকে তোলা যাবে।', 'Leave it empty if you are not sure. You can add stock later.')}</p>
            <div className="grid2"><Field label={t('আছে', 'In stock')}><QtyBox base={base} value={open.qty} onValue={(qty) => setOpen({ ...open, qty })} /></Field><Field label={t('সবটুকুর কেনা দাম', 'What all of it cost')}><Money value={open.cost} onValue={(cost) => setOpen({ ...open, cost })} /></Field>
                {v.track_expiry && <Field label={t('মেয়াদ', 'Expiry')}><DateBox value={open.expiry} onValue={(expiry) => setOpen({ ...open, expiry })} /></Field>}</div>
            {!!open.qty && open.cost !== null && <p className="soft">{t('কেনা পড়েছে', 'Cost')} {taka(Math.round((open.cost / open.qty) * (base === 'pc' ? 1 : 1000)))} / {baseName(base, true)}</p>}</div>}
        <SaveBar busy={busy} disabled={bad} onSave={save}>{t('রাখুন', 'Save')}</SaveBar>
        {camera !== null && <Camera onClose={() => setCamera(null)} onCode={(c) => { const u = units.find((x) => x.key === camera)!; change(camera, { barcodes: [...new Set([...u.barcodes, c])] }); setCamera(null); return true; }} />}
        {labels && product && <Labels product={product} onClose={() => setLabels(false)} />}
    </div>;
}

function AddCode({ onAdd }: { onAdd: (c: string) => void }) {
    const [text, setText] = useState('');
    const add = () => { const c = text.trim(); if (/^[\x21-\x7E]{3,40}$/.test(c)) { onAdd(c); setText(''); } else if (c) say(t('বারকোডে শুধু ইংরেজি সংখ্যা বা অক্ষর থাকে।', 'A barcode has only Latin digits or letters.'), true); };
    return <Text style={{ width: 180 }} value={text} onValue={setText} onBlur={add} placeholder={t('বারকোড স্ক্যান করুন', 'Scan the barcode')} aria-label={t('বারকোড', 'Barcode')} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} />;
}

interface BatchRow { id: number; batch_no: string | null; expiry: string | null; qty: number; cost: number; qty_in: number; cost_in: number; shortfall: boolean; received_at: string }
function Batches({ product: p }: { product: Product }) {
    const of = useLoad(() => (can('cost') ? api<{ batches: BatchRow[] }>('GET', `products/${p.id}/batches`) : Promise.resolve({ batches: [] })), [p.id], p.stock);
    const per = p.base === 'pc' ? 1 : 1000;
    return <section className="panel"><header><h2 className="grow">{t('স্টকে আছে', 'In stock')} {amountOf(p.stock, p.base)}</h2>{can('purchase') && <Btn onClick={() => go('buy')}>{t('মাল তুলুন', 'Add stock')}</Btn>}</header>
        <Loaded of={of}>{(d) => (d.batches.length ? <table className="list"><thead><tr><th>{t('চালান', 'Batch')}</th><th>{t('মেয়াদ', 'Expiry')}</th><th className="num">{t('আছে', 'Left')}</th><th className="num">{t('কেনা', 'Cost')} / {baseName(p.base, true)}</th></tr></thead>
            <tbody>{d.batches.map((b) => <tr key={b.id}><td>{b.shortfall ? t('আগে বিক্রি, পরে উঠবে', 'Sold before it came in') : b.batch_no ?? dateOf(b.received_at)}</td><td>{b.expiry ? dateOf(b.expiry) : <span className="soft">—</span>}</td><td className={`num ${b.qty < 0 ? 'red' : ''}`}>{amountOf(b.qty, p.base)}</td><td className="num">{b.qty > 0 ? taka(Math.round((b.cost / b.qty) * per)) : '—'}</td></tr>)}</tbody></table> : <p className="soft" style={{ padding: 16 }}>{t('স্টকে কিছু নেই।', 'Nothing in stock.')}</p>)}</Loaded></section>;
}

function Labels({ product, onClose }: { product: Product; onClose: () => void }) {
    const shop = useApp((s) => s.me!.shop.name);
    const units = product.units.filter((u) => u.barcodes.length);
    const [id, setId] = useState(units[0].id);
    const [count, setCount] = useState<number | null>(24);
    const [sheet, setSheet] = useState<Sheet>('a4');
    const unit = units.find((u) => u.id === id)!;
    return <Box title={t('বারকোড স্টিকার', 'Barcode stickers')} onClose={onClose} foot={<Btn look="main" big disabled={!count || count > 500} onClick={() => void printLabels(shop, product, unit, count!, sheet)}><Printer size={22} />{t('প্রিন্ট', 'Print')}</Btn>}>
        {units.length > 1 && <Pick value={id} onValue={setId} options={units.map((u) => [u.id, t(u.name_bn, u.name_en)])} />}
        <Field label={t('কয়টি স্টিকার', 'How many')}><NumberBox places={0} value={count} onValue={setCount} /></Field>
        <Field label={t('কাগজ', 'Paper')}><Pick value={sheet} onValue={setSheet} options={[['a4', t('A4 স্টিকার শিট, ৬৫টি', 'A4 sheet of 65')], ['roll', t('রোল, ৩৮×২৫ মিমি', 'Roll, 38×25 mm')]]} /></Field>
        <p className="soft"><PencilSimple size={16} /> {nameOf(product)}, {unit.retail ? taka(unit.retail) : t('দাম ছাড়া', 'no price')}, {unit.barcodes[0]}</p>
    </Box>;
}
