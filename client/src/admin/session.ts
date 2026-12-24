import { client } from '../lib/api';

const KEY = 'mudi:admin';
let token = sessionStorage.getItem(KEY);     // gone when the browser is closed
const heard = new Set<() => void>();
export const getToken = () => token;
export const onToken = (f: () => void) => { heard.add(f); return () => { heard.delete(f); }; };
export function setToken(next: string | null) {
    token = next;
    if (next) sessionStorage.setItem(KEY, next); else sessionStorage.removeItem(KEY);
    heard.forEach((f) => f());
}
export const api = client(getToken, () => { if (token) setToken(null); });
