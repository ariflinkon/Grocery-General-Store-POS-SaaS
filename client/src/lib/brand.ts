import tokens from '@shared/design-tokens.json';
import { API } from './api';
import { getLang } from './i18n';

export interface Brand { version: number; name_bn: string; name_en: string; title_bn?: string; title_en?: string; logo_light: string; logo_dark: string; icon: string; favicon?: string; primary: string; accent: string; letters?: { family: string; url: string; range: string }[]; register: boolean; geckox_login: string | null }

const KEY = 'mudi:brand';
let brand: Brand | null = JSON.parse(localStorage.getItem(KEY) ?? 'null');
const heard = new Set<() => void>();
export const getBrand = () => brand;
export const onBrand = (f: () => void) => { heard.add(f); return () => { heard.delete(f); }; };
export const brandName = () => (brand ? (getLang() === 'bn' ? brand.name_bn : brand.name_en) : '');

/** Dark or light letters, whichever reads better on the colour (WCAG contrast). */
export function lettersOn(hex: string): string {
    return contrast(hex, '#ffffff') >= contrast(hex, tokens.color.ink) ? '#ffffff' : tokens.color.ink;
}
export function contrast(a: string, b: string): number {
    const light = (hex: string) => {
        const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
    };
    const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
}

export function paint(b: Pick<Brand, 'primary' | 'accent'>, on: HTMLElement = document.documentElement) {
    on.style.setProperty('--primary', b.primary);
    on.style.setProperty('--accent', b.accent);
    on.style.setProperty('--on-primary', lettersOn(b.primary));
    on.style.setProperty('--on-accent', lettersOn(b.accent));
}

/** The typefaces of Branding before the one that is built in. Without internet they come from the store of the browser, or the built-in one stays. */
function letters(all: NonNullable<Brand['letters']>) {
    const own = tokens.font.family;
    const at = document.getElementById('letters') ?? document.head.appendChild(Object.assign(document.createElement('style'), { id: 'letters' }));
    at.textContent = all.length === 0 ? '' : all.map((f) => `@font-face{font-family:'${f.family}';src:url('${f.url}') format('woff2');font-weight:100 900;font-display:swap;unicode-range:${f.range}}`).join('')
        + `html:root{--font:${all.map((f) => `'${f.family}'`).join(',')},${own}}`;
}

function show() {
    if (!brand) return;
    paint(brand);
    letters(brand.letters ?? []);
    document.title = (getLang() === 'bn' ? brand.title_bn : brand.title_en) ?? brandName();
    document.getElementById('favicon')?.setAttribute('href', brand.favicon ?? brand.icon);
    heard.forEach((f) => f());
}

/** The kept look at once, then the current one from the server. A change in the admin shows without a new build. */
export async function loadBrand() {
    show();
    try {
        const res = await fetch(API + 'branding', { cache: 'no-store' });
        if (!res.ok) return;
        const next = (await res.json()) as Brand;
        if (JSON.stringify(next) !== JSON.stringify(brand)) {
            brand = next;
            localStorage.setItem(KEY, JSON.stringify(next));
            show();
        }
    } catch { /* offline: the kept look stays */ }
}
