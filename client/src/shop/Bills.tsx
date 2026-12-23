import { ArrowUUpLeft, LinkBreak, Prohibit, Receipt as Icon } from '@phosphor-icons/react';
import { useState } from 'react';
import { refund } from '../domain/calc';
import { baseName, clock, digits, qtyOf, taka, todayYmd, when } from '../domain/format';
import { t } from '../lib/i18n';
import { methodName } from '../lib/receipt';
import { api, can, get, setCart, store, useApp } from '../lib/store';
import { reload, sync } from '../lib/sync';
import type { Address, LocalSale, Method, Payment, Receipt, ReceiptItem } from '../lib/types';
import { Box, Btn, Check, DateBox, Empty, Field, go, Loaded, NumberBox, Pick, say, Text, useBusy, useLoad } from '../ui/kit';
import { Deliveries } from './Deliveries';
import { ReceiptBox } from './dialogs';
import { SendAuto } from './Messages';
import { Tabs } from './parts';

interface Row { id: number; uuid: string; memo_no: string; sold_at: string; seller: string | null; customer: { name: string; phone: string | null; uuid: string } | null; total: number; status: string; flags: string[]; payments: Payment[]; returned: number }
interface Item extends ReceiptItem { id: number; product_id: number; net: number; returned_qty: number }
interface Full extends Row { subtotal: number; discount: number; rounding: number; void_reason: string | null; token: string | null; vat: number | null; buyer_bin: string | null; delivery: Address | null; items: Item[] }

export function Bills({ id }: { id?: string }) {
    const deliver = useApp((s) => !!s.me!.shop.plan?.features.delivery);
    if (id === 'stuck') return <Stuck />;
    if (id === 'delivery') return <div className="sheet-page"><h1>{t('ডেলিভারি', 'Deliveries')}</h1><Which here="delivery" /><Deliveries /></div>;
    return id ? <Bill id={+id} /> : <BillList tabs={deliver} />;
}
const Which = ({ here }: { here: string }) => <Tabs at="bills" here={here} all={[['', t('বিল', 'Bills')], ['delivery', t('ডেলিভারি', 'Deliveries')]]} />;

const toReceipt = (s: Full): Receipt => { const { name, phone, address, logo } = get().me!.shop; return { ...s, bin: s.vat == null ? null : get().me!.shop.settings.vat_bin, shop: { name, phone, address, logo } }; };

function BillList({ tabs }: { tabs: boolean }) {
    const [date, setDate] = useState(todayYmd());
    const [q, setQ] = useState('');
    const online = useApp((s) => s.online);
    const synced = useApp((s) => s.syncedAt);
    const local = useApp((s) => s.sales);
    const [show, setShow] = useState<Receipt | null>(null);
    const list = useLoad(() => api<{ sales: Row[]; more: boolean }>('GET', `sales?date=${date}&q=${encodeURIComponent(q)}`), [date, q], synced);
    const waiting = local.filter((s) => s.status === 'waiting');
    return <div className="sheet-page">
        <div className="head"><h1 className="grow">{t('বিল', 'Bills')}</h1><div style={{ width: 170 }}><DateBox value={date} max={todayYmd()} onValue={(d) => d && setDate(d)} label={t('তারিখ', 'Date')} /></div><div style={{ width: 240 }}><Text value={q} onValue={setQ} placeholder={t('মেমো, নাম বা মোবাইল', 'Memo, name or mobile')} type="search" /></div></div>
        {tabs && <Which here="" />}
        {waiting.length > 0 && <div className="panel"><header><b className="grow">{t('এই ডিভাইসে জমা, ইন্টারনেট এলে চলে যাবে', 'Kept on this device, sent when there is internet')}</b></header><table className="list"><tbody>{waiting.map((s) => <tr key={s.uuid} className="tap" onClick={() => setShow(s.receipt)}><td>{s.memo_no}</td><td>{clock(s.receipt.sold_at)}</td><td>{s.receipt.customer?.name}</td><td className="num money">{taka(s.receipt.total)}</td></tr>)}</tbody></table></div>}
        {!online && !list.data ? <div className="panel"><header><b>{t('ইন্টারনেট নেই। এই ডিভাইসের শেষ বিলগুলো:', 'No internet. The last bills of this device:')}</b></header><table className="list"><tbody>{local.slice(0, 50).map((s) => <tr key={s.uuid} className="tap" onClick={() => setShow(s.receipt)}><td>{s.memo_no}</td><td>{when(s.receipt.sold_at)}</td><td className="num money">{taka(s.receipt.total)}</td></tr>)}</tbody></table></div>
            : <Loaded of={list}>{(d) => d.sales.length ? <div className="panel scroll"><table className="list">
                <thead><tr><th>{t('মেমো', 'Memo')}</th><th>{t('সময়', 'Time')}</th><th>{t('কাস্টমার', 'Customer')}</th><th className="no-phone">{t('কীভাবে', 'Paid by')}</th><th className="num">{t('মোট', 'Total')}</th></tr></thead>
                <tbody>{d.sales.map((s) => <tr key={s.id} className="tap" onClick={() => go(`bills/${s.id}`)}>
                    <td><a href={`#/bills/${s.id}`} style={{ color: 'inherit', textDecoration: 'none' }}><b className="nowrap">{s.memo_no}</b></a></td><td className="nowrap">{q ? when(s.sold_at) : clock(s.sold_at)}</td><td>{s.customer?.name ?? <span className="soft">—</span>}</td><td className="no-phone">{s.payments.map((p) => methodName(p.method)).join(' + ')}</td>
                    <td className="num"><span className="money" style={s.status === 'void' ? { textDecoration: 'line-through' } : undefined}>{taka(s.total)}</span>{s.status === 'void' && <div><span className="tag bad">{t('বাতিল', 'Cancelled')}</span></div>}{s.returned > 0 && <div className="small soft">{t('ফেরত', 'Returned')} {taka(s.returned)}</div>}</td></tr>)}</tbody>
            </table>{d.more && <p className="small soft" style={{ padding: 12 }}>{t('আরও বিল আছে। মেমো নম্বর লিখে খুঁজুন।', 'There are more. Search by memo number.')}</p>}</div>
                : <Empty icon={<Icon size={40} />} title={q ? t('এমন কোনো বিল নেই', 'No such bill') : t('এই দিনে কোনো বিল নেই', 'No bills on this day')} />}</Loaded>}
        {show && <ReceiptBox receipt={show} onClose={() => setShow(null)} />}
    </div>;
}

function Bill({ id }: { id: number }) {
    const bill = useLoad(() => api<{ sale: Full }>('GET', `sales/${id}`), [id]);
    const [open, setOpen] = useState<'' | 'receipt' | 'return' | 'void'>('');
    const [busy, run] = useBusy();
    return <div className="sheet-page slim"><a href="#/bills">{t('← সব বিল', '← All bills')}</a><Loaded of={bill}>{({ sale: s }) => <>
        <div className="head"><h1 className="grow">{t('মেমো', 'Memo')} {s.memo_no}</h1>{s.status === 'void' && <span className="tag bad">{t('বাতিল', 'Cancelled')}</span>}</div>
        <p className="soft">{when(s.sold_at)}{s.seller && ` · ${s.seller}`}{s.customer && ` · ${s.customer.name}`}</p>
        {s.void_reason && <p className="note bad">{t('বাতিলের কারণ:', 'Reason:')} {s.void_reason}</p>}
        {s.flags.includes('over_mrp') && <p className="note">{t('এই বিলে নির্ধারিত দামের চেয়ে বেশি ধরা হয়েছে।', 'Something in this bill was sold above its fixed price.')}</p>}
        <div className="panel"><table className="list"><tbody>{s.items.map((i) => <tr key={i.id}><td><b>{t(i.name_bn, i.name_en ?? i.name_bn)}</b><div className="small soft">{qtyOf(i)} × {taka(i.unit_price)}{i.returned_qty > 0 && <span className="red"> · {t('ফেরত', 'returned')} {qtyOf({ ...i, qty: i.returned_qty })}</span>}</div></td><td className="num money">{taka(i.total)}</td></tr>)}</tbody>
            <tfoot>{s.discount > 0 && <tr><td>{t('ছাড়', 'Discount')}</td><td className="num">{taka(-s.discount)}</td></tr>}<tr><td>{t('মোট', 'Total')}</td><td className="num" style={{ fontSize: 24 }}>{taka(s.total)}</td></tr>{s.vat !== null && <tr><td>{t('এর মধ্যে VAT', 'VAT included')}</td><td className="num">{taka(s.vat)}</td></tr>}</tfoot></table></div>
        {s.delivery && <p className="note">{t('পৌঁছাবে:', 'Deliver to:')} <b>{s.delivery.name}</b>, {s.delivery.address} <a href="#/bills/delivery">{t('ডেলিভারি দেখুন', 'See deliveries')}</a></p>}
        <p>{s.payments.map((p) => `${methodName(p.method)} ${taka(p.amount)}`).join(' · ')}</p>
        <div className="row wrap">
            <Btn look="main" onClick={() => setOpen('receipt')}><Icon size={20} />{t('রসিদ', 'Receipt')}</Btn>
            {s.status !== 'void' && <SendAuto kind="receipt" sale_id={s.id} />}
            {s.status !== 'void' && s.items.some((i) => i.returned_qty < i.qty) && <Btn onClick={() => setOpen('return')}><ArrowUUpLeft size={20} />{t('মাল ফেরত বা বদল', 'Return or exchange')}</Btn>}
            {s.status !== 'void' && can('void') && !s.returned && <Btn look="bad" onClick={() => setOpen('void')}><Prohibit size={20} />{t('বিল বাতিল', 'Cancel the bill')}</Btn>}
            {can('approve') && <Btn look="bare" busy={busy} onClick={() => run(async () => bill.setData(await api('POST', `sales/${id}/link`, { revoked: !!s.token })))}><LinkBreak size={20} />{s.token ? t('রসিদের লিংক বন্ধ করুন', 'Switch off the receipt link') : t('রসিদের লিংক চালু করুন', 'Switch on the receipt link')}</Btn>}
        </div>
        {open === 'receipt' && <ReceiptBox receipt={toReceipt(s)} note={s.status === 'void' ? t('বাতিল', 'CANCELLED') : undefined} onClose={() => setOpen('')} />}
        {open === 'void' && <Void id={id} onClose={() => setOpen('')} onDone={(sale) => { bill.setData({ sale }); setOpen(''); void sync(); }} />}
        {open === 'return' && <Return sale={s} onClose={() => setOpen('')} onDone={(sale) => { bill.setData({ sale }); setOpen(''); void sync(); }} />}
    </>}</Loaded></div>;
}

function Void({ id, onClose, onDone }: { id: number; onClose: () => void; onDone: (s: Full) => void }) {
    const [reason, setReason] = useState('');
    const [busy, run] = useBusy();
    return <Box title={t('বিল বাতিল করবেন?', 'Cancel this bill?')} onClose={onClose} foot={<Btn look="bad" big busy={busy} disabled={!reason.trim()} onClick={() => run(async () => onDone((await api<{ sale: Full }>('POST', `sales/${id}/void`, { reason })).sale))}>{t('বাতিল করুন', 'Cancel the bill')}</Btn>}>
        <p>{t('মাল স্টকে ফিরবে, টাকা আর বাকির হিসাবও উল্টে যাবে। বিলটি মুছবে না, “বাতিল” লেখা থাকবে।', 'The goods go back to stock, and money and dues are reversed. The bill stays, marked as cancelled.')}</p>
        <Field label={t('কেন বাতিল?', 'Why?')}><Text autoFocus value={reason} onValue={setReason} maxLength={190} /></Field>
        <div className="chips">{[t('ভুল মাল', 'Wrong goods'), t('কাস্টমার নেননি', 'Customer left'), t('দুইবার হয়েছে', 'Made twice')].map((r) => <button type="button" key={r} onClick={() => setReason(r)}>{r}</button>)}</div>
    </Box>;
}

function Return({ sale, onClose, onDone }: { sale: Full; onClose: () => void; onDone: (s: Full) => void }) {
    const [back, setBack] = useState<Record<number, number | null>>({});
    const [broken, setBroken] = useState<Record<number, boolean>>({});
    const [way, setWay] = useState<Method>('cash');
    const [uuid] = useState(() => crypto.randomUUID());
    const [busy, run] = useBusy();
    const rows = sale.items.filter((i) => i.returned_qty < i.qty);
    const amount = rows.reduce((a, i) => a + (back[i.id] ? refund(i.net, i.qty, i.returned_qty, Math.min(back[i.id]!, i.qty - i.returned_qty)) : 0), 0);
    const wrong = rows.some((i) => (back[i.id] ?? 0) > i.qty - i.returned_qty);
    const any = rows.some((i) => back[i.id]);
    const send = () => run(async () => {
        const r = await api<{ sale: Full; return: { uuid: string; amount: number } }>('POST', `sales/${sale.id}/return`, { uuid, method: way, items: rows.filter((i) => back[i.id]).map((i) => ({ sale_item_id: i.id, qty: back[i.id], damaged: !!broken[i.id] })) });
        onDone(r.sale);
        if (way === 'exchange') {
            setCart({ ...get().cart, exchange: { uuid: r.return.uuid, amount: r.return.amount }, customer: get().cart.customer ?? sale.customer });
            say(t(`${taka(r.return.amount)} জমা থাকল। এখন নতুন মাল দিন।`, `${taka(r.return.amount)} is kept. Now add the new goods.`));
            go('pos');
        } else say(t('ফেরত নেওয়া হয়েছে।', 'The return is saved.'));
    });
    return <Box wide title={t('কী ফেরত এল?', 'What came back?')} onClose={onClose} foot={<Btn look="main" big busy={busy} disabled={!any || wrong} onClick={send}>{way === 'exchange' ? t(`${taka(amount)} রেখে নতুন মাল দিন`, `Keep ${taka(amount)} for new goods`) : way === 'due' ? t(`বাকি থেকে ${taka(amount)} কমান`, `Take ${taka(amount)} off the due`) : t(`${taka(amount)} ফেরত দিন`, `Give back ${taka(amount)}`)}</Btn>}>
        <table className="list"><tbody>{rows.map((i) => { const left = i.qty - i.returned_qty; const loose = i.base !== 'pc' && i.factor <= 1000; return <tr key={i.id}>
            <td><b>{t(i.name_bn, i.name_en ?? i.name_bn)}</b><div className="small soft">{t('বিলে', 'In the bill')} {qtyOf({ ...i, qty: left })}</div>{!!back[i.id] && <Check on={!!broken[i.id]} onValue={(v) => setBroken({ ...broken, [i.id]: v })}>{t('নষ্ট, আর বেচা যাবে না', 'Damaged, cannot be sold')}</Check>}</td>
            <td style={{ width: 150 }}>{loose ? <NumberBox places={3} unit={baseName(i.base, true)} value={back[i.id] ?? null} onValue={(v) => setBack({ ...back, [i.id]: v })} /> : <NumberBox places={0} unit={t(i.unit_bn, i.unit_en).slice(0, 6)} value={back[i.id] == null ? null : back[i.id]! / i.factor} onValue={(v) => setBack({ ...back, [i.id]: v === null ? null : v * i.factor })} />}</td>
            <td style={{ width: 70 }}><Btn look="bare" onClick={() => setBack({ ...back, [i.id]: left })}>{t('সব', 'All')}</Btn></td></tr>; })}</tbody></table>
        {wrong && <p className="red">{t('বিলে যত ছিল তার বেশি লেখা হয়েছে।', 'More than the bill had.')}</p>}
        <Pick value={way} onValue={setWay} options={[['cash', t('নগদ ফেরত', 'Cash back')], ['exchange', t('বদলে মাল দিন', 'Exchange')], ...(sale.customer ? [['due', t('বাকি থেকে কমান', 'Off the due')] as [Method, string]] : [])]} />
    </Box>;
}

/** Bills the server refused. A manager can approve a discount that was too high for the cashier. */
function Stuck() {
    const rows = useApp((s) => s.sales.filter((x) => x.status === 'rejected').length);
    const list = useApp((s) => s.sales);
    const change = async (s: LocalSale, approve: boolean) => { await store().updateSales([{ ...s, status: 'waiting', approve }]); await reload(); void sync(); };
    return <div className="sheet-page slim">
        <h1>{t('জমা হয়নি এমন বিল', 'Bills that were not accepted')}</h1>
        {!rows && <Empty title={t('সব বিল জমা হয়েছে', 'Every bill is saved')}><Btn onClick={() => go('pos')}>{t('বিক্রিতে ফিরুন', 'Back to selling')}</Btn></Empty>}
        {list.filter((s) => s.status === 'rejected').map((s) => <div className="panel pad stack" key={s.uuid}>
            <div className="head"><b className="grow">{s.memo_no} · {when(s.receipt.sold_at)}</b><b style={{ fontSize: 20 }}>{taka(s.receipt.total)}</b></div>
            <p className="note bad">{t(s.error?.message_bn ?? '', s.error?.message ?? '')}</p>
            <p className="soft small">{s.receipt.items.map((i) => i.name_bn).join(', ')}</p>
            <div className="row wrap">{s.error?.code === 'discount_limit' && can('approve') && <Btn look="main" onClick={() => void change(s, true)}>{t('অনুমোদন দিয়ে পাঠান', 'Approve and send')}</Btn>}<Btn onClick={() => void change(s, false)}>{t('আবার পাঠান', 'Send again')}</Btn></div>
        </div>)}
        <p className="small soft">{digits(rows) !== digits(0) && t('বিলগুলো এই ডিভাইসে রাখা আছে, হারাবে না।', 'They stay on this device and are not lost.')}</p>
    </div>;
}
