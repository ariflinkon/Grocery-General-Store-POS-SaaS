/** A PIN over the app on this device. It keeps others from looking; the account itself is guarded by its password on the server. */
const KEY = 'mudi:lock';
interface Kept { salt: string; hash: string; finger: boolean; tries: number; until: number }
const read = (): Kept | null => JSON.parse(localStorage.getItem(KEY) ?? 'null');
const write = (k: Kept) => localStorage.setItem(KEY, JSON.stringify(k));
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b as ArrayBuffer)].map((x) => x.toString(16).padStart(2, '0')).join('');

async function hashOf(pin: string, salt: string) {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
    return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 60_000 }, key, 256));
}

export const lockOn = () => read() !== null;
export const lockFinger = () => read()?.finger ?? false;
export async function setLock(pin: string, finger: boolean) {
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    write({ salt, hash: await hashOf(pin, salt), finger, tries: 0, until: 0 });
}
export const setFinger = (finger: boolean) => { const k = read(); if (k) write({ ...k, finger }); };
export const dropLock = () => localStorage.removeItem(KEY);

/** After 5 wrong PINs in a row each further one costs a longer wait: 30 seconds, then a minute, then two… up to 15 minutes. */
export async function tryPin(pin: string): Promise<{ ok: boolean; wait: number }> {
    const k = read();
    if (!k) return { ok: true, wait: 0 };
    if (k.until > Date.now()) return { ok: false, wait: k.until - Date.now() };
    if (await hashOf(pin, k.salt) === k.hash) { write({ ...k, tries: 0, until: 0 }); return { ok: true, wait: 0 }; }
    const tries = k.tries + 1;
    const wait = tries < 5 ? 0 : Math.min(900_000, 30_000 * 2 ** (tries - 5));
    write({ ...k, tries, until: wait ? Date.now() + wait : 0 });
    return { ok: false, wait };
}
