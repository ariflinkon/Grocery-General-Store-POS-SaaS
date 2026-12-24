import { Backspace, Fingerprint } from '@phosphor-icons/react';
import { useCallback, useEffect, useState } from 'react';
import { digits } from '../domain/format';
import { brandName, getBrand } from '../lib/brand';
import { t } from '../lib/i18n';
import { dropLock, lockFinger, lockOn, setFinger, setLock, tryPin } from '../lib/lock';
import { APP, finger, fingerReady } from '../lib/native';
import { signOut } from '../lib/store';
import { Box, Btn, Check, say } from '../ui/kit';

const LENGTH = 4;
const AWAY = 60_000;        // a glance at another app does not lock

/** Four dots and large keys, for one thumb. */
function Keys({ value, onValue, extra }: { value: string; onValue: (v: string) => void; extra?: React.ReactNode }) {
    const press = (d: string) => value.length < LENGTH && onValue(value + d);
    useEffect(() => {
        const key = (e: KeyboardEvent) => { if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') onValue(value.slice(0, -1)); };
        addEventListener('keydown', key);
        return () => removeEventListener('keydown', key);
    });
    return <div className="pin"><div className="dots" role="status" aria-label={t(`${digits(value.length)}টি সংখ্যা দেওয়া হয়েছে`, `${value.length} digits`)}>{Array.from({ length: LENGTH }, (_, i) => <i key={i} className={i < value.length ? 'on' : ''} />)}</div>
        <div className="keys">{[...'123456789'].map((d) => <button type="button" key={d} onClick={() => press(d)}>{digits(d)}</button>)}{extra ?? <span />}<button type="button" onClick={() => press('0')}>{digits('0')}</button><button type="button" aria-label={t('মুছুন', 'Delete')} onClick={() => onValue(value.slice(0, -1))}><Backspace size={28} /></button></div></div>;
}

let opened = false;         // outside of the component: a change of the language draws everything anew

/** Covers the app at the start and after a minute away. */
export function LockScreen({ children }: { children: React.ReactNode }) {
    const [locked, setLocked] = useState(() => { opened ||= !lockOn(); return !opened; });
    useEffect(() => {
        let left = 0;
        const move = () => { if (document.visibilityState === 'hidden') left = Date.now(); else if (left && Date.now() - left > AWAY && lockOn()) { opened = false; setLocked(true); } };
        document.addEventListener('visibilitychange', move);
        return () => document.removeEventListener('visibilitychange', move);
    }, []);
    return locked ? <Locked onOpen={() => { opened = true; setLocked(false); }} /> : children;
}

function Locked({ onOpen }: { onOpen: () => void }) {
    const [pin, setPin] = useState('');
    const [note, setNote] = useState('');
    const [forgot, setForgot] = useState(false);
    const byFinger = useCallback(async () => { if (await finger()) onOpen(); }, [onOpen]);
    useEffect(() => { if (lockFinger()) void byFinger(); }, [byFinger]);
    const type = (v: string) => {
        setPin(v);
        if (v.length === LENGTH) void tryPin(v).then(({ ok, wait }) => {
            if (ok) return onOpen();
            setPin('');
            const s = Math.ceil(wait / 1000);
            setNote(wait ? t(`অনেকবার ভুল হয়েছে। ${s >= 60 ? `${digits(Math.ceil(s / 60))} মিনিট` : `${digits(s)} সেকেন্ড`} পরে চেষ্টা করুন।`, `Too many wrong PINs. Try again in ${s >= 60 ? `${Math.ceil(s / 60)} min` : `${s} seconds`}.`) : t('PIN মেলেনি।', 'Wrong PIN.'));
        });
    };
    return <div className="locked"><img src={getBrand()?.logo_dark} alt={brandName()} /><h1>{t('PIN দিন', 'Enter the PIN')}</h1><p role="alert">{note}</p>
        <Keys value={pin} onValue={type} extra={lockFinger() ? <button type="button" aria-label={t('আঙুলের ছাপ', 'Fingerprint')} onClick={() => void byFinger()}><Fingerprint size={32} /></button> : undefined} />
        <button type="button" className="link" onClick={() => setForgot(true)}>{t('PIN ভুলে গেছেন?', 'Forgot the PIN?')}</button>
        {forgot && <Box title={t('PIN ভুলে গেছেন?', 'Forgot the PIN?')} onClose={() => setForgot(false)} foot={<Btn look="main" big onClick={() => { dropLock(); void signOut().then(onOpen); }}>{t('পাসওয়ার্ড দিয়ে ঢুকি', 'Sign in with the password')}</Btn>}><p>{t('পাসওয়ার্ড দিয়ে আবার ঢুকলে নতুন PIN দিতে পারবেন। জমা না হওয়া বিল হারাবে না।', 'Sign in with your password and choose a new PIN. Bills not sent yet are kept.')}</p></Box>}</div>;
}

/** Part of the settings of a person. */
export function LockSetting() {
    const [on, setOn] = useState(lockOn);
    const [ready, setReady] = useState(false);
    const [print, setPrint] = useState(lockFinger);
    const [first, setFirst] = useState<string | null>(null);
    const [pin, setPin] = useState('');
    const [open, setOpen] = useState(false);
    useEffect(() => { void fingerReady().then(setReady); }, []);
    const start = () => { setFirst(null); setPin(''); setOpen(true); };
    const type = (v: string) => {
        setPin(v);
        if (v.length < LENGTH) return;
        if (first === null) { setFirst(v); setPin(''); return; }
        if (first !== v) { say(t('দুবার এক PIN হয়নি। আবার দিন।', 'The two PINs differ. Try again.'), true); setFirst(null); setPin(''); return; }
        void setLock(v, print && ready).then(() => { setOn(true); setOpen(false); say(t('PIN চালু হয়েছে।', 'The PIN is on.')); });
    };
    return <><div className="head lockrow"><div className="grow"><h2>{t('PIN লক', 'PIN lock')}</h2><p className="soft small">{APP ? t('অ্যাপ খুললে বা এক মিনিট দূরে থাকলে PIN চাইবে।', 'Asked when the app opens or after a minute away.') : t('এই ডিভাইসে পাতা খুললে বা এক মিনিট দূরে থাকলে PIN চাইবে।', 'Asked when this page opens or after a minute away.')}</p></div><Btn onClick={start}>{on ? t('PIN বদলান', 'Change the PIN') : t('চালু করুন', 'Switch on')}</Btn>{on && <Btn look="bad" onClick={() => { dropLock(); setOn(false); }}>{t('বন্ধ করুন', 'Switch off')}</Btn>}</div>
        {on && ready && <Check on={print} onValue={(v) => { setPrint(v); setFinger(v); }}>{t('আঙুলের ছাপ বা মুখ দিয়েও খুলবে', 'Open with a fingerprint or face as well')}</Check>}
        {open && <Box title={first === null ? t('নতুন PIN দিন', 'Choose a PIN') : t('আবার একই PIN দিন', 'The same PIN again')} onClose={() => setOpen(false)}><Keys value={pin} onValue={type} /></Box>}</>;
}
