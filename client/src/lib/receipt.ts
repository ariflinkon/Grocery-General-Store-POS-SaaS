import { digits, qtyOf, taka, when } from '../domain/format';
import { type Lang, t } from './i18n';
import type { Method, Receipt } from './types';

export const METHOD: Record<Method, [string, string]> = { cash: ['নগদ টাকা', 'Cash'], bkash: ['বিকাশ', 'bKash'], nagad: ['নগদ অ্যাপ', 'Nagad'], rocket: ['রকেট', 'Rocket'], card: ['কার্ড', 'Card'], due: ['বাকি', 'Due'], exchange: ['বদলের জমা', 'Exchange'], points: ['পয়েন্ট', 'Points'], cod: ['ডেলিভারিতে দেবেন', 'Cash on delivery'] };
export const methodName = (m: Method) => t(...METHOD[m]);

const FONT = "'Anek Bangla Variable'";
/** Printable dots: 58 mm paper has 384, 80 mm has 576. */
export const DOTS: Record<number, number> = { 58: 384, 80: 576 };

const picture = (url: string) => new Promise<HTMLImageElement | null>((done) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => done(img);
    img.onerror = () => done(null);
    img.src = url;
});

/**
 * Draws the receipt as a picture. Thermal printers have no Bangla letters and break joined ones, so they only ever get dots.
 * The same picture is shown on the screen, printed by the browser and shared from the phone.
 */
export async function drawReceipt(r: Receipt, width: number, lang: Lang, footer: string | null, note?: string): Promise<HTMLCanvasElement> {
    const W = DOTS[width] ?? 576;
    const small = W < 500;
    const base = small ? 22 : 25;
    await Promise.all([400, 600, 700].map((w) => document.fonts.load(`${w} ${base}px ${FONT}`, 'বাংলা 123')));
    const logo = r.shop.logo ? await picture(r.shop.logo) : null;
    const T = (bn: string, en: string) => (lang === 'bn' ? bn : en);
    const pad = 4;

    const paint = (g: CanvasRenderingContext2D, real: boolean): number => {
        let y = 8;
        const font = (size: number, weight = 400) => { g.font = `${weight} ${size}px ${FONT}, sans-serif`; };
        const wrap = (text: string, max: number): string[] => {
            const out: string[] = [];
            let line = '';
            for (const word of text.split(/\s+/)) {
                const next = line ? `${line} ${word}` : word;
                if (line && g.measureText(next).width > max) { out.push(line); line = word; } else line = next;
            }
            return line ? [...out, line] : out;
        };
        const text = (s: string, x: number, align: CanvasTextAlign = 'left') => { if (real) { g.textAlign = align; g.fillText(s, x, y); } };
        const center = (s: string, size: number, weight = 400) => { font(size, weight); for (const l of wrap(s, W - 2 * pad)) { y += size * 1.28; text(l, W / 2, 'center'); } };
        const pair = (a: string, b: string, size = base, weight = 400) => { font(size, weight); y += size * 1.35; text(a, pad); text(b, W - pad, 'right'); };
        const rule = (dash: boolean) => { y += 12; if (real) { g.setLineDash(dash ? [6, 5] : []); g.lineWidth = 2; g.beginPath(); g.moveTo(pad, y); g.lineTo(W - pad, y); g.stroke(); } y += 2; };

        if (logo) {
            const k = Math.min((W * 0.6) / logo.width, 110 / logo.height, 3);
            if (real) g.drawImage(logo, (W - logo.width * k) / 2, y, logo.width * k, logo.height * k);
            y += logo.height * k + 4;
        }
        center(r.shop.name, base + 11, 700);
        if (r.shop.address) center(r.shop.address, base - 3);
        if (r.shop.phone) center(T('মোবাইল: ', 'Mobile: ') + digits(r.shop.phone.replace(/^880/, '0'), lang), base - 3);
        if (r.bin) center(`BIN ${digits(r.bin, lang)}`, base - 3);
        if (note) center(note, base, 700);
        rule(false);
        pair(`${T('মেমো', 'Memo')} ${r.memo_no}`, when(r.sold_at, lang), base - 3);
        if (r.customer) pair(T('কাস্টমার', 'Customer'), r.customer.name, base - 3);
        if (r.seller) pair(T('বিক্রেতা', 'Sold by'), r.seller, base - 3);
        if (r.delivery) {
            font(base - 3, 600);
            for (const l of wrap(`${T('পৌঁছে দিন:', 'Deliver to:')} ${[r.delivery.name, r.delivery.phone && digits(r.delivery.phone.replace(/^880/, '0'), lang), r.delivery.address, r.delivery.note].filter(Boolean).join(', ')}`, W - 2 * pad)) { y += base * 1.25; text(l, pad); }
        }
        rule(false);
        for (const i of r.items) {
            font(base, 600);
            const name = lang === 'en' ? i.name_en || i.name_bn : i.name_bn;
            for (const l of wrap(name, W - 2 * pad)) { y += base * 1.35; text(l, pad); }
            const unit = lang === 'bn' ? i.unit_bn : i.unit_en;
            pair(`${qtyOf(i, lang)} × ${taka(i.unit_price, lang, false)}/${unit}`, taka(i.total, lang, false), base - 1);
            if (i.discount) pair(i.offer === i.discount ? T('অফার', 'Offer') : T('ছাড়', 'Discount'), taka(-i.discount, lang, false), base - 3);
        }
        rule(true);
        if (r.discount || r.rounding) pair(T('মালের দাম', 'Subtotal'), taka(r.subtotal, lang, false));
        if (r.discount) pair(T('ছাড়', 'Discount'), taka(-r.discount, lang, false));
        if (r.rounding) pair(T('রাউন্ডিং', 'Rounding'), taka(r.rounding, lang, false));
        y += 4;
        pair(T('মোট', 'Total'), taka(r.total, lang), base + 12, 700);
        if (r.vat != null) pair(T('এর মধ্যে VAT', 'VAT included'), taka(r.vat, lang, false), base - 3);
        rule(true);
        for (const p of r.payments) {
            if (!p.amount) continue;
            pair(METHOD[p.method][lang === 'bn' ? 0 : 1], taka(p.amount, lang, false), base, p.method === 'due' ? 700 : 400);
            if (p.tendered && p.tendered > p.amount) { pair(T('দিয়েছেন', 'Given'), taka(p.tendered, lang, false), base - 3); pair(T('ফেরত', 'Change'), taka(p.tendered - p.amount, lang, false), base - 3); }
        }
        if (r.delivery?.charge) pair(T('ডেলিভারি চার্জ (আলাদা)', 'Delivery charge (extra)'), taka(r.delivery.charge, lang, false));
        y += 12;
        center(footer || T('ধন্যবাদ, আবার আসবেন', 'Thank you, come again'), base - 1, 600);
        return Math.ceil(y + 24);
    };

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = 10;
    canvas.height = paint(canvas.getContext('2d')!, false);
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, W, canvas.height);
    g.fillStyle = g.strokeStyle = '#000';
    paint(g, true);
    return canvas;
}
