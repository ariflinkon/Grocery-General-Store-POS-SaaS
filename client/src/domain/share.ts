import type { Receipt, Statement } from '../lib/types';
import { dateOf, digits, latin, monthOf, qtyOf, taka } from './format';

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

export const dueText = (shop: string, name: string, due: number, link?: string | null) =>
    `আসসালামু আলাইকুম ${name},\n*${shop}*-এ আপনার বাকি আছে *${taka(due, 'bn')}*। সুবিধামতো দিয়ে দিলে উপকার হয়।${link ? `\nপুরো হিসাব: ${link}` : ''}\nধন্যবাদ।`;

export const linkText = (shop: string, name: string, link: string) => `${name}, *${shop}*-এ আপনার বাকির হিসাব যেকোনো সময় এখানে দেখতে পাবেন:\n${link}`;

export function statementText(shop: string, name: string, s: Statement, link?: string | null): string {
    return [`*${shop}*`, `${name}, ${monthOf(s.month, 'bn')} মাসের হিসাব`, '', ...(s.opening ? [`আগের জের: ${taka(s.opening, 'bn')}`] : []), `এ মাসে নিয়েছেন: ${taka(s.taken, 'bn')}`, `দিয়েছেন: ${taka(s.paid, 'bn')}`, `*বাকি: ${taka(s.closing, 'bn')}*`, ...(link ? ['', `মালের তালিকাসহ বিল: ${link}`] : []), '', 'ধন্যবাদ।'].join('\n');
}

export const halkhataText = (shop: string, name: string, title: string, day: string, due: number) =>
    `আসসালামু আলাইকুম ${name},\n*${shop}*-এর *${title}*-এ আপনার দাওয়াত রইল।\nতারিখ: ${dateOf(day, 'bn')}${due > 0 ? `\nআপনার খাতায় বাকি আছে ${taka(due, 'bn')}।` : ''}\nমিষ্টিমুখ করে যাবেন।`;

export const orderText = (shop: string, lines: { name: string; qty: string }[], note: string | null) =>
    [`*${shop}*`, 'এই মালগুলো পাঠাবেন:', '', ...lines.map((l, i) => `${digits(i + 1, 'bn')}. ${l.name}: ${l.qty}`), ...(note ? ['', note] : []), '', 'ধন্যবাদ।'].join('\n');
