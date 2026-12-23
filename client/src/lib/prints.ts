import { kindName } from './kinds';
import JsBarcode from 'jsbarcode';
import { mulDiv } from '../domain/calc';
import { clock, dateOf, digits, monthOf, plain, qtyOf, taka, todayYmd, when } from '../domain/format';
import { getLang, t } from './i18n';
import { esc, printPage } from './printer';
import { METHOD } from './receipt';
import type { Customer, Product, Receipt, ShopInfo, Statement, Unit } from './types';

/** An in-store EAN-13 (they begin with 2). It must not begin like the labels of the shop's scale. */
export function ownBarcode(scalePrefix: string): string {
    const n = crypto.getRandomValues(new Uint32Array(2));
    const body = (scalePrefix === '29' ? '28' : '29') + String(n[0] % 100000).padStart(5, '0') + String(n[1] % 100000).padStart(5, '0');
    const sum = [...body].reduce((s, c, i) => s + Number(c) * (i % 2 ? 3 : 1), 0);
    return body + ((10 - (sum % 10)) % 10);
}

const bars = (code: string) => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    JsBarcode(svg, code, { format: /^\d{13}$/.test(code) && ownCheck(code) ? 'EAN13' : 'CODE128', height: 34, width: 1.6, fontSize: 13, margin: 0, textMargin: 1, flat: true });
    svg.setAttribute('viewBox', `0 0 ${svg.getAttribute('width')!.replace('px', '')} ${svg.getAttribute('height')!.replace('px', '')}`);
    svg.removeAttribute('width');
    svg.removeAttribute('height');
    return svg.outerHTML;
};
const ownCheck = (d: string) => (10 - ([...d.slice(0, 12)].reduce((s, c, i) => s + Number(c) * (i % 2 ? 3 : 1), 0) % 10)) % 10 === Number(d[12]);

export type Sheet = 'a4' | 'roll';
export function printLabels(shop: string, p: Product, u: Unit, count: number, sheet: Sheet) {
    const one = `<div class="l"><small>${esc(shop)}</small><b>${esc(p.name_bn)}</b>${bars(u.barcodes[0])}<strong>${u.retail ? esc(taka(u.retail)) : ''}${u.retail && u.name_bn !== 'পিস' ? ` <small>/ ${esc(u.name_bn)}</small>` : ''}</strong></div>`;
    const css = '.l{box-sizing:border-box;overflow:hidden;text-align:center;line-height:1.15;color:#000;display:flex;flex-direction:column;align-items:center;justify-content:center}.l small{font-size:6.5pt}.l b{font-size:8pt;max-height:2.3em;overflow:hidden}.l strong{font-size:9.5pt}.l strong small{font-weight:400}.l svg{width:30mm;height:8.5mm}'
        + (sheet === 'a4' ? '@page{size:A4;margin:10.7mm 4.7mm}body{display:grid!important;grid-template-columns:repeat(5,38.1mm);column-gap:2.5mm;align-content:start}.l{height:21.2mm;width:38.1mm;padding:1mm;break-inside:avoid}' : '@page{size:38mm 25mm;margin:0}.l{height:25mm;width:38mm;padding:1mm;break-after:page}');
    return printPage(one.repeat(count), css);
}

/** The price list a shop must show, on one or more A4 pages in large letters. */
export function printPriceList(shop: ShopInfo, products: Product[]) {
    const main = (p: Product) => p.units.find((u) => u.is_default) ?? p.units[0];
    const cats = [...new Set(products.map((p) => p.category ?? t('অন্যান্য', 'Other')))].sort((a, b) => a.localeCompare(b, 'bn'));
    const body = cats.map((c) => `<tbody><tr class="c"><td colspan="3">${esc(kindName(c))}</td></tr>${products.filter((p) => (p.category ?? t('অন্যান্য', 'Other')) === c).sort((a, b) => a.name_bn.localeCompare(b.name_bn, 'bn')).map((p) => `<tr><td>${esc(t(p.name_bn, p.name_en ?? p.name_bn))}</td><td>${esc(t(main(p).name_bn, main(p).name_en))}</td><td class="n">${esc(taka(main(p).retail!))}</td></tr>`).join('')}</tbody>`).join('');
    return printPage(`<h1>${esc(shop.name)}</h1><p>${esc(t('আজকের মূল্যতালিকা', 'Price list'))} · ${esc(dateOf(todayYmd()))}</p><table>${body}</table>`,
        '@page{size:A4;margin:14mm}body{color:#000;background:#fff}h1{font-size:26pt;text-align:center;margin:0}p{text-align:center;font-size:14pt;margin:0 0 6mm}table{width:100%;border-collapse:collapse;font-size:15pt}td{padding:1.4mm 2mm;border-bottom:.3mm solid #999}.c td{font-weight:700;border-bottom:.6mm solid #000;padding-top:4mm}.n{text-align:right;font-weight:700;white-space:nowrap}tr{break-inside:avoid}');
}

/** The same bill as an invoice on office paper. */
export function printInvoice(r: Receipt, size: 'A4' | 'A5', footer: string | null, note?: string) {
    const lang = getLang();
    const row = (a: string, b: string, strong = false) => `<tr class="${strong ? 's' : ''}"><td colspan="4">${esc(a)}</td><td class="n">${esc(b)}</td></tr>`;
    const items = r.items.map((i, n) => `<tr><td>${digits(n + 1)}</td><td>${esc(t(i.name_bn, i.name_en || i.name_bn))}${i.discount ? `<br><small>${esc(t('ছাড়', 'Discount'))} ${esc(taka(i.discount))}</small>` : ''}</td><td class="n">${esc(qtyOf(i))}</td><td class="n">${esc(taka(i.unit_price, lang, false))}<small>/${esc(t(i.unit_bn, i.unit_en))}</small></td><td class="n">${esc(taka(i.total, lang, false))}</td></tr>`).join('');
    const phone = (p: string) => digits(p.replace(/^880/, '0'));
    return printPage(`<header>${r.shop.logo ? `<img src="${esc(r.shop.logo)}">` : ''}<div><h1>${esc(r.shop.name)}</h1><p>${esc([r.shop.address, r.shop.phone && phone(r.shop.phone)].filter(Boolean).join(' · '))}</p></div><div class="m"><b>${esc(t('বিল', 'Invoice'))} ${esc(r.memo_no)}</b><br>${esc(when(r.sold_at))}${note ? `<br><b>${esc(note)}</b>` : ''}</div></header>
        ${r.customer ? `<p class="to">${esc(t('ক্রেতা:', 'To:'))} <b>${esc(r.customer.name)}</b> ${r.customer.phone ? esc(phone(r.customer.phone)) : ''}</p>` : ''}
        <table><thead><tr><th>${esc(t('নং', 'No'))}</th><th>${esc(t('বিবরণ', 'Item'))}</th><th class="n">${esc(t('পরিমাণ', 'Quantity'))}</th><th class="n">${esc(t('দর', 'Price'))}</th><th class="n">${esc(t('টাকা', 'Amount'))}</th></tr></thead><tbody>${items}</tbody>
        <tfoot>${r.discount || r.rounding ? row(t('মালের দাম', 'Subtotal'), taka(r.subtotal)) : ''}${r.discount ? row(t('ছাড়', 'Discount'), taka(-r.discount)) : ''}${r.rounding ? row(t('রাউন্ডিং', 'Rounding'), taka(r.rounding)) : ''}${row(t('মোট', 'Total'), taka(r.total), true)}${r.payments.filter((p) => p.amount).map((p) => row(t(...METHOD[p.method]), taka(p.amount))).join('')}</tfoot></table>
        <footer><span>${esc(footer || t('ধন্যবাদ, আবার আসবেন', 'Thank you, come again'))}</span><span class="sign">${esc(t('বিক্রেতার স্বাক্ষর', 'Signature'))}</span></footer>`,
    `@page{size:${size};margin:${size === 'A5' ? 9 : 15}mm}body{font-size:${size === 'A5' ? 9.5 : 11.5}pt;color:#000;background:#fff}header{display:flex;gap:5mm;align-items:center;border-bottom:.6mm solid #000;padding-bottom:3mm}header img{max-height:18mm;max-width:36mm}header div:nth-last-child(2){flex:1}h1{font-size:1.8em;margin:0}p{margin:0}.m{text-align:right}.to{margin:4mm 0}table{width:100%;border-collapse:collapse;margin-top:4mm}th{text-align:left;border-bottom:.4mm solid #000;padding:1.5mm}td{padding:1.5mm;border-bottom:.2mm solid #bbb;vertical-align:top}.n{text-align:right;white-space:nowrap}tfoot td{border:0;text-align:right;padding-block:.8mm}.s td{font-size:1.5em;font-weight:700}tr{break-inside:avoid}thead{display:table-header-group}footer{display:flex;justify-content:space-between;margin-top:16mm}.sign{border-top:.2mm solid #000;padding:1mm 6mm 0}`);
}

/** A customer's month on A4, with every item taken. */
export function printStatement(shop: ShopInfo, c: Customer, s: Statement) {
    const phone = (p: string | null) => (p ? digits(p.replace(/^880/, '0')) : '');
    const names: Record<string, string> = { opening: t('আগের খাতার বাকি', 'From the old book'), sale: t('মেমো', 'Memo'), sale_void: t('বিল বাতিল', 'Cancelled'), return: t('মাল ফেরত', 'Returned'), receive: t('টাকা দিয়েছেন', 'Paid') };
    let left = s.opening;
    const rows = s.entries.map((e) => { left += e.amount; return `<tr><td>${esc(dateOf(e.at))}</td><td><b>${esc(names[e.type] ?? e.type)} ${esc(e.memo_no ?? '')}</b>${e.items.map((i) => `<div>${esc(t(i.name_bn, i.name_en || i.name_bn))} · ${esc(qtyOf(i))} · ${esc(taka(i.total))}</div>`).join('')}${e.total !== null && e.total !== e.amount ? `<div>${esc(t('তখনই দিয়েছেন', 'Paid then'))} ${esc(taka(e.total - e.amount))}</div>` : ''}</td><td class="n">${e.amount > 0 ? esc(taka(e.amount)) : ''}</td><td class="n">${e.amount < 0 ? esc(taka(-e.amount)) : ''}</td><td class="n">${esc(taka(left))}</td></tr>`; }).join('');
    return printPage(`<header>${shop.logo ? `<img src="${esc(shop.logo)}">` : ''}<div><h1>${esc(shop.name)}</h1><p>${esc([shop.address, phone(shop.phone)].filter(Boolean).join(' · '))}</p></div><div class="n"><b>${esc(monthOf(s.month))}</b></div></header><p class="to"><b>${esc(c.name)}</b> ${esc([phone(c.phone), c.address].filter(Boolean).join(' · '))}</p>
        <table><thead><tr><th>${esc(t('তারিখ', 'Date'))}</th><th>${esc(t('বিবরণ', 'What'))}</th><th class="n">${esc(t('বাকি নিলেন', 'Took'))}</th><th class="n">${esc(t('দিলেন', 'Paid'))}</th><th class="n">${esc(t('রইল', 'Left'))}</th></tr></thead><tbody><tr><td></td><td>${esc(t('আগের জের', 'Brought forward'))}</td><td></td><td></td><td class="n">${esc(taka(s.opening))}</td></tr>${rows}</tbody></table>
        <div class="end"><span>${esc(t('মোট বাকি', 'Due'))}</span><b>${esc(taka(s.closing))}</b></div>`,
    '@page{size:A4;margin:14mm}body{color:#000;background:#fff;font-size:11pt}header{display:flex;gap:5mm;align-items:center;border-bottom:.6mm solid #000;padding-bottom:3mm}header img{max-height:18mm;max-width:36mm}header div:nth-last-child(2){flex:1}h1{font-size:19pt;margin:0}p{margin:0}.to{margin:4mm 0;font-size:12.5pt}table{width:100%;border-collapse:collapse}th{text-align:left;border-bottom:.4mm solid #000;padding:1.5mm}td{padding:1.5mm;border-bottom:.2mm solid #bbb;vertical-align:top}td div{font-size:10pt}td:first-child{white-space:nowrap}.n{text-align:right;white-space:nowrap}tr{break-inside:avoid}thead{display:table-header-group}.end{display:flex;justify-content:space-between;align-items:baseline;border-top:.6mm solid #000;margin-top:3mm;padding-top:2mm;font-size:14pt}.end b{font-size:22pt}');
}

/** Mushak-6.3, the tax invoice of the NBR. Always in Bangla, like the form. The prices of the shop hold the VAT, so it is taken out per line. */
export function printMushak(r: Receipt) {
    const num = (paisa: number) => esc(taka(paisa, 'bn', false));
    const phone = (p: string | null | undefined) => (p ? digits(p.replace(/^880/, '0'), 'bn') : '');
    const line = (k: string, v: string | null | undefined) => `<p>${esc(k)}: <b>${esc(v || '')}</b></p>`;
    const rows = r.items.map((i, n) => {
        const all = i.net ?? i.total;
        const vat = i.vat ?? 0;
        const whole = i.qty % i.factor === 0;
        const count = whole ? digits(i.qty / i.factor, 'bn') : plain(mulDiv(i.qty, 1000, i.factor), 3, 'bn');
        return `<tr><td>${digits(n + 1, 'bn')}</td><td class="t">${esc(i.name_bn)}</td><td>${esc(i.unit_bn)}</td><td>${esc(count)}</td><td>${num(mulDiv(all - vat, i.factor, i.qty))}</td><td>${num(all - vat)}</td><td>${digits(0, 'bn')}</td><td>${digits(0, 'bn')}</td><td>${esc(plain(i.vat_bp ?? 0, 2, 'bn'))}%</td><td>${num(vat)}</td><td>${num(all)}</td></tr>`;
    }).join('');
    const vat = r.vat ?? 0;
    return printPage(`<div class="gov"><b>গণপ্রজাতন্ত্রী বাংলাদেশ সরকার</b><br>জাতীয় রাজস্ব বোর্ড<span>মূসক-৬.৩</span></div><h1>কর চালানপত্র</h1><p class="c">[বিধি ৪০ এর উপ-বিধি (১) এর দফা (গ) ও দফা (চ) দ্রষ্টব্য]</p>
        <div class="c">${line('নিবন্ধিত ব্যক্তির নাম', r.shop.name)}${line('নিবন্ধিত ব্যক্তির বিআইএন', r.bin && digits(r.bin, 'bn'))}${line('চালানপত্র ইস্যুর ঠিকানা', r.shop.address)}</div>
        <div class="two"><div>${line('ক্রেতার নাম', r.customer?.name ?? r.delivery?.name)}${line('ক্রেতার বিআইএন', r.buyer_bin && digits(r.buyer_bin, 'bn'))}${line('ক্রেতার ঠিকানা', r.delivery?.address ?? phone(r.customer?.phone))}${line('সরবরাহের গন্তব্যস্থল', r.delivery?.address)}${line('যানবাহনের প্রকৃতি ও নম্বর', '')}</div><div>${line('চালানপত্র নম্বর', r.memo_no)}${line('ইস্যুর তারিখ', dateOf(r.sold_at, 'bn'))}${line('ইস্যুর সময়', clock(r.sold_at, 'bn'))}</div></div>
        <table><thead><tr><th>ক্রমিক</th><th>পণ্য বা সেবার বর্ণনা (প্রযোজ্য ক্ষেত্রে ব্র্যান্ড নামসহ)</th><th>সরবরাহের একক</th><th>পরিমাণ</th><th>একক মূল্য (টাকায়)</th><th>মোট মূল্য (টাকায়)</th><th>সম্পূরক শুল্কের হার</th><th>সম্পূরক শুল্কের পরিমাণ (টাকায়)</th><th>মূল্য সংযোজন করের হার / সুনির্দিষ্ট কর</th><th>মূল্য সংযোজন কর / সুনির্দিষ্ট করের পরিমাণ (টাকায়)</th><th>সকল প্রকার শুল্ক ও করসহ মূল্য</th></tr><tr class="no">${Array.from({ length: 11 }, (_, i) => `<td>(${digits(i + 1, 'bn')})</td>`).join('')}</tr></thead><tbody>${rows}
        <tr class="s"><td colspan="5">সর্বমোট</td><td>${num(r.total - vat)}</td><td></td><td>${digits(0, 'bn')}</td><td></td><td>${num(vat)}</td><td>${num(r.total)}</td></tr></tbody></table>
        <div class="sign">${line('প্রতিষ্ঠান কর্তৃপক্ষের দায়িত্বপ্রাপ্ত ব্যক্তির নাম', '')}${line('পদবি', '')}${line('স্বাক্ষর', '')}${line('সীল', '')}</div><p class="f">* সকল প্রকার কর ব্যতীত মূল্য</p>`,
    '@page{size:A4;margin:12mm}body{color:#000;background:#fff;font-size:10pt}p{margin:0 0 1mm}.gov{text-align:center;position:relative;font-size:11pt}.gov span{position:absolute;right:0;top:0;border:.3mm solid #000;padding:1mm 4mm;font-weight:700}h1{text-align:center;font-size:14pt;margin:2mm 0 0}.c{text-align:center}.two{display:flex;justify-content:space-between;gap:8mm;margin:5mm 0 3mm}table{width:100%;border-collapse:collapse;font-size:8.5pt}th,td{border:.2mm solid #000;padding:1mm;text-align:right;font-weight:400}th{text-align:center;vertical-align:top;font-weight:600}.no td{text-align:center}td.t{text-align:left}.s td{font-weight:700}tr{break-inside:avoid}thead{display:table-header-group}.sign{margin-top:10mm}.sign p{margin-bottom:3mm}.f{margin-top:6mm;font-size:8.5pt}');
}
