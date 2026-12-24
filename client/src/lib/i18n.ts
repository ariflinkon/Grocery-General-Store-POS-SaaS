export type Lang = 'bn' | 'en';
let lang: Lang = (typeof localStorage !== 'undefined' && (localStorage.getItem('mudi:lang') as Lang)) || 'bn';
const heard = new Set<() => void>();

export const getLang = () => lang;
export function setLang(next: Lang) {
    lang = next;
    localStorage.setItem('mudi:lang', next);
    document.documentElement.lang = next;
    heard.forEach((f) => f());
}
export const onLang = (f: () => void) => { heard.add(f); return () => { heard.delete(f); }; };
/** Both languages stand side by side where they are used, so neither can go missing. */
export const t = (bn: string, en: string) => (lang === 'bn' ? bn : en);
