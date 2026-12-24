import { BookOpenText, CashRegister, ShoppingBagOpen, Vault, Warning } from '@phosphor-icons/react';
import { clock, dateOf, digits, taka, todayYmd } from '../domain/format';
import { t } from '../lib/i18n';
import { api, can, useApp } from '../lib/store';
import { Loaded, useLoad } from '../ui/kit';
import type { Alerts } from './Stock';

interface Day { bills: number; sold: number; net: number; profit: number; due_given: number; due_received: number; due_total: number; hours: number[]; deliveries: number; notices: number }

export function Today() {
    const shop = useApp((s) => s.me!.shop);
    const synced = useApp((s) => s.syncedAt);
    const waiting = useApp((s) => s.sales.filter((x) => x.status === 'waiting').reduce((a, x) => a + x.receipt.total, 0));
    const day = useLoad(() => api<Day>('GET', 'dashboard'), [], synced);
    const alerts = useLoad(() => api<Alerts>('GET', 'stock/alerts'), []);
    const soon = alerts.data?.expiring.filter((b) => b.days <= shop.settings.expiry_days).length ?? 0;
    const low = alerts.data?.low.length ?? 0;
    return <div className="sheet-page">
        <div className="head"><h1 className="grow">{shop.name}</h1><span className="soft">{dateOf(todayYmd())}</span></div>
        <div className="today">
            <div className="stack" style={{ gap: 20 }}>
                <Loaded of={day}>{(d) => <>
                    <div className="sold"><span className="soft">{t(`আজকের বিক্রি, ${digits(d.bills)}টি বিলে`, `Sold today, ${d.bills} bills`)}</span><b>{taka(d.net + waiting)}</b>{waiting > 0 && <span className="small soft">{t(`এর মধ্যে ${taka(waiting)} এখনো জমা হয়নি`, `${taka(waiting)} of it is not sent yet`)}</span>}</div>
                    <Hours of={d.hours} />
                    <div className="tally">
                        <div><span>{t('লাভ', 'Profit')}</span><b className={d.profit < 0 ? 'red' : ''}>{taka(d.profit)}</b></div>
                        <div><span>{t('আজ বাকি দিয়েছেন', 'Due given today')}</span><b>{taka(d.due_given)}</b></div>
                        <div><span>{t('আজ বাকি আদায়', 'Due received today')}</span><b>{taka(d.due_received)}</b></div>
                        <div><span>{t('মোট বাকি পাওনা', 'All dues')}</span><b className={d.due_total > 0 ? 'red' : ''}>{taka(d.due_total)}</b></div>
                    </div>
                    {(d.deliveries > 0 || d.notices > 0) && <div className="row wrap">{d.deliveries > 0 && <a className="btn" href="#/bills/delivery">{t(`${digits(d.deliveries)}টি ডেলিভারি বাকি`, `${d.deliveries} deliveries open`)}</a>}{d.notices > 0 && can('settings') && <a className="btn" href="#/notices">{t(`${digits(d.notices)}টি নতুন খবর`, `${d.notices} new notices`)}</a>}</div>}
                    <p className="small soft">{t(`হিসাব ${clock(new Date().toISOString())} পর্যন্ত`, `As of ${clock(new Date().toISOString())}`)}</p>
                    <a href="#/report" className="only-phone">{t('পুরো লাভ-ক্ষতি দেখুন', 'See all profit and loss')}</a>
                </>}</Loaded>
            </div>
            <nav className="quick" aria-label={t('দ্রুত কাজ', 'Quick actions')}>
                <a className="first" href="#/pos"><CashRegister size={32} />{t('বিক্রি শুরু করুন', 'Open POS')}</a>
                <a href="#/due"><BookOpenText size={26} />{t('বাকি আদায়', 'Receive due')}</a>
                {can('purchase') && <a href="#/buy"><ShoppingBagOpen size={26} />{t('মাল তুলুন', 'Add purchase')}</a>}
                <a href="#/stock"><Warning size={26} />{t('কম স্টক ও মেয়াদ', 'Low stock & expiry')}{low + soon > 0 && <span className="push tag warn">{digits(low + soon)}</span>}</a>
                <a href="#/cash"><Vault size={26} />{t('ক্যাশ ক্লোজিং', 'Cash closing')}</a>
            </nav>
        </div>
    </div>;
}

/** Sales by the hour, from the first hour with a bill (8 at the latest) to the last. */
function Hours({ of }: { of: number[] }) {
    const top = Math.max(...of);
    if (!top) return null;
    const first = Math.min(8, of.findIndex(Boolean));
    const last = Math.max(20, of.findLastIndex(Boolean));
    const span = of.slice(first, last + 1);
    const hour = (h: number) => clock(`2026-01-01T${String(h).padStart(2, '0')}:00:00+06:00`).replace(/:(00|০০)/, '');
    return <div role="img" aria-label={t('ঘণ্টা অনুযায়ী বিক্রি', 'Sales by the hour')}>
        <div className="hours">{span.map((v, i) => <i key={i} style={{ height: `${v ? Math.max(3, (v / top) * 100) : 0}%` }} title={`${hour(first + i)}: ${taka(v)}`} />)}</div>
        <div className="hours-x"><span>{hour(first)}</span><span>{hour(Math.round((first + last) / 2))}</span><span>{hour(last)}</span></div>
    </div>;
}
