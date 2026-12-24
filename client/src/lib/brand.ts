import tokens from '@shared/design-tokens.json';
import { API } from './api';
import { getLang } from './i18n';

export interface Brand { version: number; name_bn: string; name_en: string; logo_light: string; logo_dark: string; icon: string; primary: string; accent: string; register: boolean; geckox_login: string | null }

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

function show() {
    if (!brand) return;
    paint(brand);
    document.title = brandName();
    document.getElementById('favicon')?.setAttribute('href', brand.icon);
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
