import { useEffect, useState } from 'react';
import { brandName, getBrand } from '../lib/brand';
import { setLang, t } from '../lib/i18n';
import { api, deviceUuid, signIn } from '../lib/store';
import type { Me } from '../lib/types';
import { Bad, Btn, Field, go, problem, say, Text, useLang, usePath, Wait } from '../ui/kit';

const native = !!import.meta.env.VITE_API_URL;
const device = () => ({ uuid: deviceUuid(), platform: (import.meta.env.VITE_PLATFORM as string) ?? 'web' });

/** Signing in, a new shop, and a forgotten password. */
export function Gate() {
    const [page, arg] = usePath();
    const lang = useLang();
    const brand = getBrand();
    return <div className="gate">
        <aside>
            {brand ? <img src={brand.logo_dark} alt={brandName()} /> : <span />}
            <ul>
                <li>{t('ওজন লিখলে দাম, ১০০ টাকার চাল লিখলে ওজন', 'Type a weight for the price, or ৳100 of rice for the weight')}</li>
                <li>{t('ইন্টারনেট গেলেও বিক্রি আর রসিদ চলে', 'Selling and receipts go on when the internet is down')}</li>
                <li>{t('বাকির খাতা, স্টক আর ক্যাশ এক জায়গায়', 'Due book, stock and cash in one place')}</li>
            </ul>
            <span />
        </aside>
        <main>
            {page === 'enter' && arg ? <Enter code={arg} /> : page === 'register' && brand?.register && !native ? <Register /> : page === 'forgot' ? <Forgot /> : <Login />}
            <button type="button" className="btn bare" style={{ marginTop: 16, justifySelf: 'start' }} onClick={() => setLang(lang === 'bn' ? 'en' : 'bn')}>{lang === 'bn' ? 'English' : 'বাংলা'}</button>
        </main>
    </div>;
}

function useForm(send: () => Promise<void>) {
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    return { error, busy, onSubmit: async (e: React.FormEvent) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        try { await send(); } catch (x) { setError(problem(x)); setBusy(false); }
    } };
}
const enter = async (path: string, body: object) => { const answer = await api<Me & { token: string }>('POST', path, { ...body, device: device() }); go(''); await signIn(answer); };

function Login() {
    const [login, setLogin] = useState('');
    const [password, setPassword] = useState('');
    const f = useForm(() => enter('auth/login', { login, password }));
    const brand = getBrand();
    return <form onSubmit={f.onSubmit}>
        <h1>{t('লগইন করুন', 'Sign in')}</h1>
        {f.error && <Bad text={f.error} />}
        <Field label={t('মোবাইল নম্বর বা ইমেইল', 'Mobile number or e-mail')}><Text value={login} onValue={setLogin} autoComplete="username" autoFocus required /></Field>
        <Field label={t('পাসওয়ার্ড', 'Password')}><Text type="password" value={password} onValue={setPassword} autoComplete="current-password" required /></Field>
        <Btn type="submit" look="main" big full busy={f.busy}>{t('ঢুকুন', 'Sign in')}</Btn>
        {brand?.geckox_login && !native && <a className="btn full" href={brand.geckox_login}>{t('GeckoX অ্যাকাউন্ট দিয়ে ঢুকুন', 'Sign in with a GeckoX account')}</a>}
        <div className="row" style={{ justifyContent: 'space-between' }}><a href="#/forgot">{t('পাসওয়ার্ড ভুলে গেছেন?', 'Forgot the password?')}</a>{brand?.register && !native && <a href="#/register">{t('নতুন দোকান খুলুন', 'Open a new shop')}</a>}</div>
    </form>;
}

function Register() {
    const [v, set] = useState({ shop: '', name: '', login: '', password: '' });
    const f = useForm(() => enter('auth/register', v));
    const on = (k: keyof typeof v) => (x: string) => set({ ...v, [k]: x });
    return <form onSubmit={f.onSubmit}>
        <h1>{t('নতুন দোকান', 'New shop')}</h1>
        {f.error && <Bad text={f.error} />}
        <Field label={t('দোকানের নাম', 'Name of the shop')}><Text value={v.shop} onValue={on('shop')} autoFocus required maxLength={160} /></Field>
        <Field label={t('আপনার নাম', 'Your name')}><Text value={v.name} onValue={on('name')} autoComplete="name" required maxLength={120} /></Field>
        <Field label={t('মোবাইল নম্বর বা ইমেইল', 'Mobile number or e-mail')}><Text value={v.login} onValue={on('login')} autoComplete="username" required /></Field>
        <Field label={t('পাসওয়ার্ড', 'Password')} hint={t('কমপক্ষে ৮ অক্ষর', 'At least 8 characters')}><Text type="password" value={v.password} onValue={on('password')} autoComplete="new-password" minLength={8} required /></Field>
        <Btn type="submit" look="main" big full busy={f.busy}>{t('দোকান খুলুন', 'Open the shop')}</Btn>
        <a href="#/login">{t('আগেই অ্যাকাউন্ট আছে', 'I have an account')}</a>
    </form>;
}

function Forgot() {
    const [sent, setSent] = useState(false);
    const [v, set] = useState({ login: '', code: '', password: '' });
    const f = useForm(async () => {
        if (!sent) { await api('POST', 'auth/forgot', { login: v.login }); setSent(true); throw new Error(''); }
        await api('POST', 'auth/reset', v);
        say(t('পাসওয়ার্ড বদলেছে। নতুন পাসওয়ার্ড দিয়ে ঢুকুন।', 'The password is changed. Sign in with it.'));
        go('login');
    });
    return <form onSubmit={f.onSubmit}>
        <h1>{t('পাসওয়ার্ড ভুলে গেছেন', 'Forgotten password')}</h1>
        {f.error && <Bad text={f.error} />}
        {!sent ? <Field label={t('মোবাইল নম্বর বা ইমেইল', 'Mobile number or e-mail')}><Text value={v.login} onValue={(login) => set({ ...v, login })} autoFocus required /></Field> : <>
            <p className="note">{t('অ্যাকাউন্ট থাকলে একটি ৬ সংখ্যার কোড পাঠানো হয়েছে। ১০ মিনিট চলবে।', 'If there is an account, a 6-digit code is on its way. It works for 10 minutes.')}</p>
            <Field label={t('কোড', 'Code')}><Text value={v.code} onValue={(code) => set({ ...v, code: code.replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d))) })} inputMode="numeric" autoComplete="one-time-code" autoFocus required /></Field>
            <Field label={t('নতুন পাসওয়ার্ড', 'New password')} hint={t('কমপক্ষে ৮ অক্ষর', 'At least 8 characters')}><Text type="password" value={v.password} onValue={(password) => set({ ...v, password })} autoComplete="new-password" minLength={8} required /></Field>
        </>}
        <Btn type="submit" look="main" big full busy={f.busy}>{sent ? t('পাসওয়ার্ড বদলান', 'Change the password') : t('কোড পাঠান', 'Send a code')}</Btn>
        <a href="#/login">{t('লগইনে ফিরুন', 'Back to sign in')}</a>
    </form>;
}

function Enter({ code }: { code: string }) {
    const [error, setError] = useState('');
    useEffect(() => { enter('auth/handoff', { code }).catch((e) => setError(problem(e))); }, [code]);
    return error ? <div className="stack"><Bad text={error} /><a href="#/login">{t('লগইনে যান', 'Go to sign in')}</a></div> : <Wait />;
}
