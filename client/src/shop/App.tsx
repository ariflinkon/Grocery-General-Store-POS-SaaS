import { ArrowsClockwise, Bell, BookOpenText, CashRegister, ChartBar, CloudCheck, CloudSlash, ChatText, DotsThree, Gift, HouseLine, Package, Receipt, ShoppingBagOpen, Storefront, UserCircle, UsersThree, Vault, Warning } from '@phosphor-icons/react';
import { lazy, type ReactNode, Suspense, useEffect, useSyncExternalStore } from 'react';
import { digits } from '../domain/format';
import { brandName, getBrand, onBrand } from '../lib/brand';
import { setLang, t } from '../lib/i18n';
import { can, useApp } from '../lib/store';
import { startSync, sync } from '../lib/sync';
import { go, Toasts, useLang, usePath, Wait } from '../ui/kit';
import { Gate } from './Gate';
import { LockScreen } from './Lock';
import { Pos } from './Pos';

const Today = lazy(() => import('./Today').then((m) => ({ default: m.Today })));
const Bills = lazy(() => import('./Bills').then((m) => ({ default: m.Bills })));
const Due = lazy(() => import('./Due').then((m) => ({ default: m.Due })));
const Goods = lazy(() => import('./Goods').then((m) => ({ default: m.Goods })));
const Stock = lazy(() => import('./Stock').then((m) => ({ default: m.Stock })));
const Buy = lazy(() => import('./Buy').then((m) => ({ default: m.Buy })));
const Cash = lazy(() => import('./Cash').then((m) => ({ default: m.Cash })));
const Report = lazy(() => import('./Report').then((m) => ({ default: m.Report })));
const Offers = lazy(() => import('./Offers').then((m) => ({ default: m.Offers })));
const Team = lazy(() => import('./Team').then((m) => ({ default: m.Team })));
const Clock = lazy(() => import('./Team').then((m) => ({ default: m.Clock })));
const Notices = lazy(() => import('./Notices').then((m) => ({ default: m.Notices })));
const Messages = lazy(() => import('./Messages').then((m) => ({ default: m.Messages })));
const Settings = lazy(() => import('./Settings').then((m) => ({ default: m.Settings })));

interface Place { path: string; name: string; icon: typeof Package; needs?: string; feature?: string; aside?: boolean; draw: (rest: string[]) => ReactNode }
const places = (messages: boolean): Place[] => [
    { path: 'today', name: t('আজ', 'Today'), icon: HouseLine, needs: 'reports', draw: () => <Today /> },
    { path: 'pos', name: t('বিক্রি', 'Sell'), icon: CashRegister, needs: 'sell', draw: () => <Pos /> },
    { path: 'bills', name: t('বিল', 'Bills'), icon: Receipt, needs: 'sell', draw: (r) => <Bills id={r[0]} /> },
    { path: 'due', name: t('বাকির খাতা', 'Due book'), icon: BookOpenText, needs: 'customers', draw: (r) => <Due path={r} /> },
    { path: 'goods', name: t('মালপত্র', 'Goods'), icon: Package, draw: (r) => <Goods id={r[0]} /> },
    { path: 'stock', name: t('স্টক', 'Stock'), icon: Warning, needs: 'stock', draw: (r) => <Stock tab={r[0]} /> },
    { path: 'buy', name: t('মাল তুলুন', 'Stock in'), icon: ShoppingBagOpen, needs: 'purchase', draw: (r) => <Buy path={r} /> },
    { path: 'cash', name: t('ক্যাশ', 'Cash'), icon: Vault, needs: 'cash', draw: (r) => <Cash tab={r[0]} /> },
    { path: 'report', name: t('হিসাব', 'Reports'), icon: ChartBar, needs: 'reports', draw: (r) => <Report tab={r[0]} /> },
    { path: 'offers', name: t('অফার', 'Offers'), icon: Gift, needs: 'approve', feature: 'offers', aside: true, draw: () => <Offers /> },
    { path: 'team', name: t('হাজিরা ও বেতন', 'Attendance and pay'), icon: UsersThree, needs: 'approve', feature: 'staff_pay', aside: true, draw: () => <Team /> },
    { path: 'notices', name: t('খবর', 'Notices'), icon: Bell, needs: 'settings', aside: true, draw: () => <Notices /> },
    { path: 'settings', name: t('সেটিংস', 'Settings'), icon: Storefront, draw: (r) => <Settings tab={r[0]} /> },
    ...(messages ? [{ path: 'messages', name: t('মেসেজ', 'Messages'), icon: ChatText, needs: 'approve', aside: true, draw: () => <Messages /> }] : []),
];


export function App() {
    const lang = useLang();
    const token = useApp((s) => s.token);
    useSyncExternalStore(onBrand, getBrand);
    return <><div style={{ height: '100%' }} key={lang}>{token ? <LockScreen><Shop /></LockScreen> : <Gate />}</div><Toasts /></>;
}

function Shop() {
    const path = usePath();
    const me = useApp((s) => s.me)!;
    useEffect(startSync, []);
    const all = places(!!me.messages).filter((p) => (!p.needs || can(p.needs)) && (!p.feature || me.shop.plan?.features[p.feature]));
    const home = can('reports') ? 'today' : 'pos';
    const here = all.find((p) => p.path === path[0]);
    useEffect(() => { if (!here && path[0] !== 'more') go(home); });
    const phone = [
        ['pos', t('বিক্রি', 'Sell'), CashRegister], ['due', t('বাকি', 'Due'), BookOpenText], can('stock') ? ['stock', t('স্টক', 'Stock'), Package] : ['goods', t('স্টক', 'Stock'), Package],
        can('reports') ? ['today', t('রিপোর্ট', 'Report'), ChartBar] : ['bills', t('বিল', 'Bills'), Receipt], ['more', t('আরও', 'More'), DotsThree],
    ] as [string, string, typeof Package][];
    const onPhone = path[0] === 'report' ? 'today' : phone.some((p) => p[0] === path[0]) ? path[0] : 'more';
    return <div className="frame">
        <header className="bar">
            <a className="logo no-phone" href={'#/' + home}><img src={getBrand()?.logo_dark} alt={brandName()} /></a>
            <span className="title only-phone cut">{here?.name ?? t('আরও', 'More')}</span>
            <nav aria-label={t('মেনু', 'Menu')}>{all.filter((p) => !p.aside).map((p) => <a key={p.path} href={'#/' + p.path} aria-current={p === here ? 'page' : undefined}>{p.name}</a>)}<a href="#/more" aria-current={here ? (here.aside ? 'page' : undefined) : 'page'}>{t('আরও', 'More')}</a></nav>
            {can('settings') && <a className="state bell" href="#/notices" aria-label={me.notices ? t(`${digits(me.notices)}টি নতুন খবর`, `${me.notices} new notices`) : t('খবর', 'Notices')}><Bell size={22} />{me.notices > 0 && <b>{digits(Math.min(me.notices, 99))}</b>}</a>}
            <SyncState />
            <a className="state no-phone" href="#/settings/me" title={me.user.name} style={{ textDecoration: 'none' }}><UserCircle size={22} /><span className="cut" style={{ maxWidth: 110 }}>{me.user.name}</span></a>
        </header>
        <Strip />
        <main className="page" key={here?.path ?? 'more'}><Suspense fallback={<Wait />}>{here ? here.draw(path.slice(1)) : <More places={all} />}</Suspense></main>
        <nav className="tabs" aria-label={t('মেনু', 'Menu')}>{phone.map(([to, name, Icon]) => <a key={to} href={'#/' + to} aria-current={onPhone === to ? 'page' : undefined}><Icon size={25} weight={onPhone === to ? 'fill' : 'regular'} />{name}</a>)}</nav>
    </div>;
}

function SyncState() {
    const online = useApp((s) => s.online);
    const syncing = useApp((s) => s.syncing);
    const waiting = useApp((s) => s.sales.filter((x) => x.status === 'waiting').length);
    const Icon = !online ? CloudSlash : syncing && waiting ? ArrowsClockwise : CloudCheck;
    const text = !online ? (waiting ? t(`অফলাইন · ${digits(waiting)}টি বিল জমা`, `Offline · ${waiting} bills kept`) : t('অফলাইন', 'Offline')) : waiting ? t(`${digits(waiting)}টি বিল যাচ্ছে`, `Sending ${waiting}`) : t('সব জমা আছে', 'All saved');
    return <button type="button" className="state" onClick={() => void sync()} title={t('এখনই মিলিয়ে নিন', 'Sync now')}><Icon size={20} className={syncing && waiting ? 'spin' : ''} />{text}</button>;
}

/** One line under the bar, only when something needs a person. */
function Strip() {
    const online = useApp((s) => s.online);
    const failed = useApp((s) => s.failed);
    const shop = useApp((s) => s.me!.shop);
    const stuck = useApp((s) => s.sales.filter((x) => x.status === 'rejected').length);
    if (stuck) return <div className="strip bad row"><span className="grow">{t(`${digits(stuck)}টি বিল জমা হয়নি, দেখা দরকার।`, `${stuck} bills were not accepted and need a look.`)}</span><a href="#/bills/stuck" style={{ color: 'inherit' }}>{t('দেখুন', 'Look')}</a></div>;
    if (!shop.writable || (shop.access_until && new Date(shop.access_until).getTime() < Date.now())) return <div className="strip bad">{t('প্যাকেজের মেয়াদ শেষ। পুরোনো হিসাব দেখা যাবে, নতুন বিল হবে না।', 'The package has ended. You can read everything, but not make new bills.')}</div>;
    if (online && failed) return <div className="strip bad row"><span className="grow">{t('সার্ভার থেকে নতুন হিসাব আসছে না, তাই পুরোনোটা দেখা যেতে পারে।', 'Nothing new comes from the server, so what you see may be old.')} {failed}</span><button type="button" className="link" style={{ color: 'inherit' }} onClick={() => void sync()}>{t('আবার চেষ্টা', 'Try again')}</button></div>;
    const days = shop.access_until ? Math.ceil((new Date(shop.access_until).getTime() - Date.now()) / 864e5) : 99;
    if (days <= 5 && can('settings')) return <div className="strip">{t(`প্যাকেজের মেয়াদ আর ${digits(days)} দিন আছে।`, `The package ends in ${days} days.`)}</div>;
    return null;
}

function More({ places: all }: { places: Place[] }) {
    const me = useApp((s) => s.me)!;
    const lang = useLang();
    return <div className="sheet-page">
        <div><h1>{me.shop.name}</h1><p className="soft">{me.user.name}</p></div>
        <Clock />
        <div className="quick">{all.filter((p) => !['pos', 'due'].includes(p.path)).map((p) => <a key={p.path} href={'#/' + p.path} className={p.aside || p.path === 'settings' ? '' : 'only-phone'}><p.icon size={26} />{p.name}</a>)}</div>
        <button type="button" className="btn" onClick={() => setLang(lang === 'bn' ? 'en' : 'bn')}>{lang === 'bn' ? 'English' : 'বাংলা'}</button>
    </div>;
}
