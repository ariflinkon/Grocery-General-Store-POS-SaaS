import { t } from './i18n';

/** On the web the API is beside the app. The phone apps are built with VITE_API_URL. */
export const API = (import.meta.env.VITE_API_URL as string | undefined) ?? (typeof location === 'undefined' ? 'http://localhost/api/v1/' : new URL('../api/v1/', location.href).href);
export const SITE = new URL('../../', API).href;

export class ApiError extends Error {
    constructor(public code: string, message: string, public status: number) { super(message); }
    get offline() { return this.status === 0; }
}

interface Body { error?: { code: string; message: string; message_bn: string }; errors?: Record<string, string[]>; message?: string }

export function client(token: () => string | null, signedOut: () => void) {
    return async function call<T>(method: string, path: string, body?: unknown, seconds = 25): Promise<T> {
        const stop = new AbortController();
        const timer = setTimeout(() => stop.abort(), seconds * 1000);
        let res: Response;
        const form = body instanceof FormData;
        try {
            const key = token();
            res = await fetch(API + path, {
                method, signal: stop.signal, body: body === undefined ? undefined : form ? body : JSON.stringify(body),
                headers: { Accept: 'application/json', ...(form || body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(key ? { Authorization: `Bearer ${key}` } : {}) },
            });
        } catch {
            throw new ApiError('offline', t('ইন্টারনেট নেই। সংযোগ এলে আবার চেষ্টা করুন।', 'No internet. Try again when you are connected.'), 0);
        } finally {
            clearTimeout(timer);
        }
        const data = (await res.json().catch(() => null)) as (T & Body) | null;
        if (res.ok && data) return data;
        if (res.status === 401) signedOut();
        const first = data?.errors && Object.values(data.errors)[0]?.[0];
        throw new ApiError(data?.error?.code ?? 'failed',
            data?.error ? t(data.error.message_bn, data.error.message) : first && /[ঀ-৿]/.test(first) ? first
            : res.status === 422 ? t('কোনো ঘর ঠিকমতো পূরণ হয়নি। দেখে আবার চেষ্টা করুন।', first ?? 'Something is not filled in correctly.')
            : res.status === 429 ? t('অনেকবার চেষ্টা হয়েছে। এক মিনিট পরে আবার করুন।', 'Too many tries. Wait a minute.')
            : t('সার্ভারে সমস্যা হয়েছে। একটু পরে আবার চেষ্টা করুন।', 'The server had a problem. Try again shortly.'), res.status);
    };
}
