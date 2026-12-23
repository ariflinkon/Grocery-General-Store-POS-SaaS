import { ArrowsClockwise, CalendarBlank, WarningCircle, X } from '@phosphor-icons/react';
import { type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { dateOf, parseScaled, plain } from '../domain/format';
import { getLang, onLang, t } from '../lib/i18n';

// ------------------------------------------------------------------ addresses: #/due/abc

export const go = (to: string) => { location.hash = '#/' + to; };
export function usePath(): string[] {
    const hash = useSyncExternalStore((f) => { addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, () => location.hash);
    return hash.replace(/^#\/?/, '').split('?')[0].split('/').map(decodeURIComponent);
}
export const useLang = () => useSyncExternalStore(onLang, getLang);

// ------------------------------------------------------------------ small parts

type Look = 'plain' | 'main' | 'go' | 'bad' | 'bare';
export function Btn({ look = 'plain', big, full, busy, className = '', children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { look?: Look; big?: boolean; full?: boolean; busy?: boolean }) {
    return <button type="button" {...rest} disabled={rest.disabled || busy} className={`btn ${look === 'plain' ? '' : look} ${big ? 'big' : ''} ${full ? 'full' : ''} ${className}`}>{busy && <ArrowsClockwise className="spin" size={18} />}{children}</button>;
}

export function Field({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
    return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}

export function Text({ value, onValue, className = '', ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'value'> & { value: string; onValue: (v: string) => void }) {
    return <input {...rest} className={`input ${className}`} value={value} onChange={(e) => onValue(e.target.value)} />;
}

/** A number box that takes Bangla and English digits and gives a whole number of 1/10^places parts, or null. */
export function NumberBox({ value, onValue, places, className = '', unit, taka, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'value'> & { value: number | null; onValue: (v: number | null) => void; places: number; unit?: string; taka?: boolean }) {
    const show = (v: number | null) => (v === null ? '' : plain(v, places));
    const [text, setText] = useState(() => show(value));
    const read = (s: string) => (s.trim() === '' ? null : parseScaled(s, places));
    useEffect(() => { if (read(text) !== value) setText(show(value)); /* changed from outside */ }, [value]); // eslint-disable-line
    const wrong = text.trim() !== '' && read(text) === null;
    const box = <input inputMode={places ? 'decimal' : 'numeric'} autoComplete="off" {...rest} aria-invalid={wrong} className={`input ${taka ? 'money' : ''} ${wrong ? 'wrong' : ''} ${className}`} value={text}
        onFocus={(e) => { e.target.select(); rest.onFocus?.(e); }} onChange={(e) => { setText(e.target.value); onValue(read(e.target.value)); }} />;
    return unit || taka ? <span className={`unitbox ${taka ? 'left' : ''}`}>{box}<b>{taka ? '৳' : unit}</b></span> : box;
}
export const Money = (p: Omit<Parameters<typeof NumberBox>[0], 'places' | 'taka'>) => <NumberBox {...p} places={2} taka />;

/** A date in words. The browser's own box shows month/day/year on many computers here, which is easily read wrong. */
export function DateBox({ value, onValue, label, ...rest }: { value: string; onValue: (v: string) => void; label?: string; min?: string; max?: string }) {
    return <span className="input datebox">{value ? dateOf(value) : <span className="soft">{t('তারিখ বাছুন', 'Choose a date')}</span>}<CalendarBlank size={20} />
        <input type="date" {...rest} aria-label={label} value={value} onClick={(e) => { try { e.currentTarget.showPicker(); } catch { /* typing still works */ } }} onChange={(e) => onValue(e.target.value)} /></span>;
}

export function Pick<T extends string | number>({ value, options, onValue, label }: { value: T; options: [T, string][]; onValue: (v: T) => void; label?: string }) {
    return <div className="pick" role="group" aria-label={label}>{options.map(([v, name]) => <button type="button" key={v} aria-pressed={v === value} onClick={() => onValue(v)}>{name}</button>)}</div>;
}
export const Check = ({ on, onValue, children }: { on: boolean; onValue: (v: boolean) => void; children: ReactNode }) => <label className="check"><input type="checkbox" checked={on} onChange={(e) => onValue(e.target.checked)} /><span>{children}</span></label>;

export function Box({ title, onClose, children, foot, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; foot?: ReactNode; wide?: boolean }) {
    const ref = useRef<HTMLDialogElement>(null);
    const id = useId();
    useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
    return <dialog ref={ref} className={`box ${wide ? 'wide' : ''}`} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose(); }} onMouseDown={(e) => { if (e.target === ref.current) onClose(); }}>
        <header><h2 id={id} className="grow">{title}</h2><button type="button" className="icon" onClick={onClose} aria-label={t('বন্ধ করুন', 'Close')}><X size={22} /></button></header>
        <div className="in">{children}</div>
        {foot && <footer>{foot}</footer>}
    </dialog>;
}

export const Empty = ({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) => <div className="empty">{icon}<b>{title}</b>{children}</div>;
export const Wait = () => <div className="wait" aria-label={t('আসছে…', 'Loading…')}><i /><i /><i /><i /></div>;
export const Bad = ({ text, again }: { text: string; again?: () => void }) => <div className="note bad row" role="alert"><WarningCircle size={22} className="red" /><span className="grow">{text}</span>{again && <Btn onClick={again}>{t('আবার চেষ্টা', 'Try again')}</Btn>}</div>;

// ------------------------------------------------------------------ messages at the bottom

let toast: { text: string; bad: boolean } | null = null;
let toastTimer = 0;
const toastHeard = new Set<() => void>();
export function say(text: string, bad = false) {
    toast = { text, bad };
    toastHeard.forEach((f) => f());
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => { toast = null; toastHeard.forEach((f) => f()); }, bad ? 6000 : 3000);
}
export function Toasts() {
    const now = useSyncExternalStore((f) => { toastHeard.add(f); return () => { toastHeard.delete(f); }; }, () => toast);
    return now && <div className={`toast ${now.bad ? 'bad' : ''}`} role="status">{now.text}</div>;
}
export const problem = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ------------------------------------------------------------------ server data

/** Other deps are other data: the old answer goes away. A new `fresh` only reads again, and what is open on the screen stays. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[], fresh?: unknown) {
    const [state, setState] = useState<{ data?: T; error?: string }>({});
    const turn = useRef(0);
    const run = useCallback(() => {
        const mine = ++turn.current;
        setState((s) => ({ data: s.data }));
        load().then((data) => { if (mine === turn.current) setState({ data }); }, (e) => { if (mine === turn.current) setState((s) => ({ data: s.data, error: problem(e) })); });
    }, [...deps, fresh]); // eslint-disable-line
    useEffect(() => setState({}), deps); // eslint-disable-line
    useEffect(run, [run]);
    return { ...state, again: run, setData: (data: T) => setState({ data }) };
}
export function Loaded<T>({ of, children }: { of: { data?: T; error?: string; again: () => void }; children: (data: T) => ReactNode }) {
    return <>{of.error && <Bad text={of.error} again={of.again} />}{of.data !== undefined ? children(of.data) : !of.error && <Wait />}</>;
}

/** Runs a save: one at a time, and says what went wrong. */
export function useBusy() {
    const [busy, setBusy] = useState(false);
    const run = async (work: () => Promise<unknown>) => {
        if (busy) return;
        setBusy(true);
        try { await work(); } catch (e) { say(problem(e), true); } finally { setBusy(false); }
    };
    return [busy, run] as const;
}
