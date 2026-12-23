import { ArrowsLeftRight, ChartBar, PaperPlaneTilt, Palette, SignOut, SlidersHorizontal, Stack, Storefront } from '@phosphor-icons/react';
import { useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { brandName, getBrand, loadBrand, onBrand } from '../lib/brand';
import { getLang, setLang, t } from '../lib/i18n';
import { Btn, Field, Text, Toasts, useBusy, useLang, usePath } from '../ui/kit';
import { Branding } from './Branding';
import { Channels } from './Channels';
import { Messaging, Usage } from './Messaging';
import { Plans } from './Plans';
import { api, getToken, onToken, setToken } from './session';
import { Shops, System } from './Shops';
import '../styles/app.css';
import './admin.css';

function App() {
    const lang = useLang();
    const signed = useSyncExternalStore(onToken, getToken);
    useSyncExternalStore(onBrand, getBrand);
    return <><div style={{ height: '100%' }} key={lang}>{signed ? <Panel /> : <SignIn />}</div><Toasts /></>;
}

function SignIn() {
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [busy, run] = useBusy();
    return <div className="admin-gate"><form className="panel pad stack" onSubmit={(e) => { e.preventDefault(); void run(async () => setToken((await api<{ token: string }>('POST', 'admin/login', { email, password })).token)); }}>
        <img src={getBrand()?.logo_light} alt={brandName()} /><h1>{t('সুপার অ্যাডমিন', 'Super admin')}</h1>
        <Field label={t('ইমেইল', 'E-mail')}><Text type="email" autoComplete="username" autoFocus value={email} onValue={setEmail} /></Field><Field label={t('পাসওয়ার্ড', 'Password')}><Text type="password" autoComplete="current-password" value={password} onValue={setPassword} /></Field>
        <Btn type="submit" look="main" big busy={busy} disabled={!email || !password}>{t('ঢুকুন', 'Sign in')}</Btn></form></div>;
}

function Panel() {
    const [at] = usePath();
    const all = [['shops', t('দোকান', 'Shops'), Storefront, Shops], ['branding', t('ব্র্যান্ডিং', 'Branding'), Palette, Branding], ['channels', t('চ্যানেল কন্ট্রোল', 'Channel control'), ArrowsLeftRight, Channels], ['messaging', t('মেসেজের সার্ভিস', 'Message services'), PaperPlaneTilt, Messaging], ['usage', t('মেসেজের হিসাব', 'Message usage'), ChartBar, Usage], ['plans', t('প্যাকেজ', 'Packages'), Stack, Plans], ['system', t('সিস্টেম', 'System'), SlidersHorizontal, System]] as const;
    const here = all.find((x) => x[0] === at) ?? all[0];
    const Page = here[3];
    return <div className="admin"><aside><img src={getBrand()?.logo_dark} alt={brandName()} /><nav>{all.map(([k, name, Icon]) => <a key={k} href={`#/${k}`} aria-current={k === here[0] ? 'page' : undefined}><Icon size={22} />{name}</a>)}</nav>
        <div className="row"><button type="button" onClick={() => setLang(getLang() === 'bn' ? 'en' : 'bn')}>{getLang() === 'bn' ? 'English' : 'বাংলা'}</button><button type="button" className="push row" onClick={() => { void api('POST', 'admin/logout').catch(() => {}).finally(() => setToken(null)); }}><SignOut size={20} />{t('বেরিয়ে যান', 'Sign out')}</button></div></aside>
        <main key={here[0]}><Page /></main></div>;
}

document.documentElement.lang = getLang();
void loadBrand().then(() => createRoot(document.getElementById('root')!).render(<App />));
