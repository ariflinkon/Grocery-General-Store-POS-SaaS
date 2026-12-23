import { getLang, type Lang } from '../lib/i18n';

const BN = '০১২৩৪৫৬৭৮৯';
export const digits = (s: string | number, lang: Lang = getLang()) => (lang === 'bn' ? String(s).replace(/\d/g, (d) => BN[+d]) : String(s));
export const latin = (s: string) => s.replace(/[০-৯]/g, (d) => String(BN.indexOf(d)));

/** 1,23,456 as it is written in Bangladesh. */
export function group(whole: string): string {
    if (whole.length <= 3) return whole;
    return whole.slice(0, -3).replace(/\B(?=(\d\d)+(?!\d))/g, ',') + ',' + whole.slice(-3);
}

/** Paisa as taka. Paisa show only when there are some. */
export function taka(paisa: number, lang: Lang = getLang(), sign = true): string {
    const abs = Math.abs(paisa);
    const rest = abs % 100;
    const text = group(String((abs - rest) / 100)) + (rest ? '.' + String(rest).padStart(2, '0') : '');
    return (paisa < 0 ? '−' : '') + (sign ? '৳' : '') + digits(text, lang);
}

/** "১২.৫" or "12.50" into a whole number of 1/scale parts, without floating point. null when it is no number. */
export function parseScaled(text: string, places: number): number | null {
    const m = /^(\d{0,12})(?:\.(\d*))?$/.exec(latin(text).replace(/[,\s৳]/g, ''));
    if (!m || (!m[1] && !m[2])) return null;
    if ((m[2] ?? '').slice(places).replace(/0/g, '')) return null;
    return Number(m[1] || '0') * 10 ** places + Number((m[2] ?? '').slice(0, places).padEnd(places, '0') || '0');
}
export const parseTaka = (text: string) => parseScaled(text, 2);

/** For an input box: 1250 → "12.5" in the digits of the language. */
export function plain(value: number, places: number, lang: Lang = getLang()): string {
    const s = String(Math.abs(value)).padStart(places + 1, '0');
    const rest = places ? s.slice(-places).replace(/0+$/, '') : '';
    return (value < 0 ? '-' : '') + digits((places ? s.slice(0, -places) : s) + (rest ? '.' + rest : ''), lang);
}

export type Base = 'g' | 'ml' | 'pc';
const NAMES: Record<Base, { bn: [string, string]; en: [string, string] }> = {
    g: { bn: ['গ্রাম', 'কেজি'], en: ['g', 'kg'] }, ml: { bn: ['মিলি', 'লিটার'], en: ['ml', 'l'] }, pc: { bn: ['পিস', 'পিস'], en: ['pc', 'pc'] },
};
export const baseName = (base: Base, big: boolean, lang: Lang = getLang()) => NAMES[base][lang][big ? 1 : 0];

/** Stock and weights the way people say them: 48.5 kg, 250 g, 12 pieces. */
export function amountOf(qty: number, base: Base, lang: Lang = getLang()): string {
    const big = base !== 'pc' && Math.abs(qty) >= 1000;
    return `${big ? plain(qty, 3, lang) : digits(qty, lang).replace('-', '−')} ${baseName(base, big, lang)}`;
}

/** How a line of a bill reads: "২ ডজন", "১.৪৭১ কেজি", "৩ × ১০০ গ্রাম". */
export function qtyOf(l: { qty: number; base: Base; factor: number; unit_bn: string; unit_en: string }, lang: Lang = getLang()): string {
    if (l.base !== 'pc' && (l.factor === 1000 || l.qty % l.factor !== 0)) return amountOf(l.qty, l.base, lang);
    const n = l.qty % l.factor === 0 ? digits(l.qty / l.factor, lang) : null;
    if (n === null) return amountOf(l.qty, l.base, lang);
    const unit = lang === 'bn' ? l.unit_bn : l.unit_en;
    return `${n} ${/^[\d০-৯]/.test(unit) ? '× ' : ''}${unit}`;
}

const zone = 'Asia/Dhaka';
/** The part of the day as it is said here: ভোর, সকাল, দুপুর, বিকাল, সন্ধ্যা, রাত. */
const PARTS: [number, string][] = [[4, 'রাত'], [6, 'ভোর'], [12, 'সকাল'], [15, 'দুপুর'], [18, 'বিকাল'], [20, 'সন্ধ্যা'], [24, 'রাত']];
export function clock(iso: string, lang: Lang = getLang()): string {
    const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso)).split(':').map(Number);
    const time = `${h % 12 || 12}:${String(m).padStart(2, '0')}`;
    return lang === 'bn' ? `${PARTS.find(([to]) => h < to)![1]} ${digits(time, 'bn')}` : `${time} ${h < 12 ? 'AM' : 'PM'}`;
}
export const when = (iso: string, lang: Lang = getLang()) => `${new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-GB', { timeZone: zone, day: 'numeric', month: 'short' }).format(new Date(iso))}, ${clock(iso, lang)}`;
/** A date (2026-12-24) as it is, or the day in Dhaka of a moment. */
export const dateOf = (at: string, lang: Lang = getLang()) => new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-GB', { timeZone: at.length > 10 ? zone : 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(at.length > 10 ? at : at + 'T00:00:00Z'));
export const todayYmd = (add = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(Date.now() + add * 864e5);
export const monthOf = (ym: string, lang: Lang = getLang()) => new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-GB', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(ym + '-01T00:00:00Z'));
export const daysSince = (iso: string) => Math.floor((Date.now() - new Date(iso).getTime()) / 864e5);
