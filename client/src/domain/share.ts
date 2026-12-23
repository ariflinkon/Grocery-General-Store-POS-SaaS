import type { Receipt } from '../lib/types';
import { latin, qtyOf, taka } from './format';

/** 01711-000000, +880 1711 000000 or Bangla digits → 8801711000000. null when it is no Bangladeshi mobile number. */
export function phone880(raw: string | null | undefined): string | null {
    const m = /^(?:00)?(?:88)?0?(1[3-9]\d{8})$/.exec(latin(raw ?? '').replace(/\D/g, ''));
    return m ? '880' + m[1] : null;
}

/** Opens the shopkeeper's own WhatsApp with the text ready. Without a number WhatsApp asks whom to send it to. */
export const waLink = (text: string, phone?: string | null) => `https://wa.me/${phone880(phone) ?? ''}?text=${encodeURIComponent(text)}`;

export function receiptText(r: Receipt, link: string | null): string {
    const lines = r.items.map((i) => `${i.name_bn} — ${qtyOf(i, 'bn')} = ${taka(i.total, 'bn')}`);
    const due = r.payments.filter((p) => p.method === 'due').reduce((s, p) => s + p.amount, 0);
    return [
        `*${r.shop.name}*`, `মেমো: ${r.memo_no}`, '', ...(lines.length > 15 ? [...lines.slice(0, 15), `… আরও ${lines.length - 15}টি`] : lines), '',
        ...(r.discount ? [`ছাড়: ${taka(r.discount, 'bn')}`] : []), `*মোট: ${taka(r.total, 'bn')}*`, ...(due ? [`বাকি: ${taka(due, 'bn')}`] : []),
        ...(link ? ['', `রসিদ: ${link}`] : []), '', 'ধন্যবাদ, আবার আসবেন।',
    ].join('\n');
}

export const dueText = (shop: string, name: string, due: number) =>
    `আসসালামু আলাইকুম ${name},\n*${shop}*-এ আপনার বাকি আছে *${taka(due, 'bn')}*। সুবিধামতো দিয়ে দিলে উপকার হয়।\nধন্যবাদ।`;
