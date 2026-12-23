import { useState } from 'react';
import { ChartBar } from '@phosphor-icons/react';
import { dateOf, digits, taka, todayYmd } from '../domain/format';
import { t } from '../lib/i18n';
import { api } from '../lib/store';
import { DateBox, Empty, Loaded, Pick, useLoad } from '../ui/kit';

type Key = 'bills' | 'sold' | 'returned' | 'net' | 'cost' | 'lost' | 'expense' | 'profit' | 'due_given' | 'due_received';
type Day = { date: string } & Record<Key, number>;

export function Report() {
    const first = todayYmd().slice(0, 8) + '01';
    const [from, setFrom] = useState(todayYmd(-6));
    const [to, setTo] = useState(todayYmd());
    const span = to === todayYmd() ? (from === todayYmd(-6) ? 'week' : from === first ? 'month' : from === todayYmd(-29) ? 'thirty' : '') : '';
    const of = useLoad(() => api<{ days: Day[] }>('GET', `reports/days?from=${from}&to=${to}`), [from, to]);
    return <div className="sheet-page">
        <div className="head"><h1 className="grow">{t('লাভ-ক্ষতির হিসাব', 'Profit and loss')}</h1>
            <Pick value={span} onValue={(k) => { setTo(todayYmd()); setFrom(k === 'week' ? todayYmd(-6) : k === 'month' ? first : todayYmd(-29)); }} options={[['week', t('৭ দিন', '7 days')], ['month', t('এই মাস', 'This month')], ['thirty', t('৩০ দিন', '30 days')]]} />
            <div className="row"><DateBox value={from} max={to} label={t('শুরু', 'From')} onValue={(d) => d && setFrom(d)} /><DateBox value={to} min={from} max={todayYmd()} label={t('শেষ', 'To')} onValue={(d) => d && setTo(d)} /></div></div>
        <Loaded of={of}>{({ days }) => { const sum = (k: Key) => days.reduce((a, d) => a + d[k], 0); const rows = [...days].reverse().filter((d) => d.bills || d.returned || d.expense || d.lost || d.due_received || d.cost); const row = (name: string, v: number, end = false) => <div className={end ? 'end' : ''}><span>{name}</span><b className={end && v < 0 ? 'red' : ''}>{taka(v)}</b></div>;
            return rows.length ? <><div className="panel pad" style={{ maxWidth: 560 }}><div className="settle">
                {row(t(`বিক্রি, ${digits(sum('bills'))}টি বিল`, `Sales, ${sum('bills')} bills`), sum('sold'))}{sum('returned') > 0 && row(t('ফেরত নেওয়া মাল', 'Returned goods'), -sum('returned'))}{row(t('বিক্রি হওয়া মালের কেনা দাম', 'What those goods cost'), -sum('cost'))}{sum('lost') !== 0 && row(t('নষ্ট ও ঘাটতি', 'Damage and loss'), -sum('lost'))}{sum('expense') > 0 && row(t('খরচ', 'Expenses'), -sum('expense'))}{row(sum('profit') < 0 ? t('ক্ষতি', 'Loss') : t('লাভ', 'Profit'), sum('profit'), true)}</div></div>
                <div className="panel scroll"><table className="list"><thead><tr><th>{t('তারিখ', 'Date')}</th><th className="num">{t('বিল', 'Bills')}</th><th className="num">{t('বিক্রি', 'Sold')}</th><th className="num no-phone">{t('কেনা দাম', 'Cost')}</th><th className="num no-phone">{t('ক্ষতি', 'Lost')}</th><th className="num no-phone">{t('খরচ', 'Expense')}</th><th className="num">{t('লাভ', 'Profit')}</th><th className="num no-phone">{t('বাকি দিলেন', 'Due given')}</th><th className="num no-phone">{t('আদায়', 'Received')}</th></tr></thead>
                    <tbody>{rows.map((d) => <tr key={d.date}><td style={{ whiteSpace: 'nowrap' }}>{dateOf(d.date)}</td><td className="num">{digits(d.bills)}</td><td className="num">{taka(d.net)}</td><td className="num no-phone">{taka(d.cost)}</td><td className="num no-phone">{d.lost ? taka(d.lost) : ''}</td><td className="num no-phone">{d.expense ? taka(d.expense) : ''}</td><td className={`num money ${d.profit < 0 ? 'red' : ''}`}>{taka(d.profit)}</td><td className="num no-phone">{d.due_given ? taka(d.due_given) : ''}</td><td className="num no-phone">{d.due_received ? taka(d.due_received) : ''}</td></tr>)}</tbody></table></div>
                <p className="soft small">{t('লাভ হিসাব হয় প্রতিটি মালের আসল কেনা দাম থেকে। কেনা দাম না লেখা মালের খরচ শূন্য ধরা হয়।', 'Profit uses the real cost of each batch. Goods without a written cost count as zero cost.')}</p></>
                : <Empty icon={<ChartBar size={40} />} title={t('এই সময়ে কোনো বিক্রি নেই', 'No sales in this period')} />; }}</Loaded>
    </div>;
}
