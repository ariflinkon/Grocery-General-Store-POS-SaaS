import { expect, test } from 'vitest';
import type { Product } from '../lib/types';
import { amountOf, parseScaled, parseTaka, qtyOf, taka } from './format';
import { findCode, overCap, readScaleLabel, search } from './scan';
import { phone880, waLink } from './share';

const unit = (o = {}) => ({ id: 1, name_bn: 'কেজি', name_en: 'kg', factor: 1000, retail: 6800, wholesale: null, mrp: null, gov_price: null, is_default: true, barcodes: [], ...o });
const product = (o = {}): Product => ({ id: 1, name_bn: 'মিনিকেট চাল', name_en: 'Miniket rice', shortcode: 'mc', plu: 12, base: 'g', category: 'চাল', low_stock: 0, track_expiry: false, on_price_list: true, active: true, vat_bp: null, stock: 0, units: [unit()], ...o }) as Product;

test('money and weight as people write them', () => {
    expect(taka(12345678, 'bn')).toBe('৳১,২৩,৪৫৬.৭৮');
    expect(taka(-20000, 'en')).toBe('−৳200');
    expect(parseTaka('৳১,২৫০.৫')).toBe(125050);
    expect(parseTaka('12.345')).toBeNull();
    expect(parseTaka('abc')).toBeNull();
    expect(parseScaled('.২৫', 3)).toBe(250);
    expect(parseScaled('0.1', 3)! + parseScaled('0.2', 3)!).toBe(300);
    expect(amountOf(48500, 'g', 'bn')).toBe('৪৮.৫ কেজি');
    expect(amountOf(250, 'g', 'en')).toBe('250 g');
    expect(qtyOf({ qty: 24, base: 'pc', factor: 12, unit_bn: 'ডজন', unit_en: 'dozen' }, 'bn')).toBe('২ ডজন');
    expect(qtyOf({ qty: 1471, base: 'g', factor: 1000, unit_bn: 'কেজি', unit_en: 'kg' }, 'bn')).toBe('১.৪৭১ কেজি');
    expect(qtyOf({ qty: 50000, base: 'g', factor: 50000, unit_bn: 'বস্তা', unit_en: 'sack' }, 'bn')).toBe('১ বস্তা');
});

test('search in Bangla, English and by short code', () => {
    const all = [product(), product({ id: 2, name_bn: 'চাল কুমড়া', name_en: 'Ash gourd', shortcode: 'ck' }), product({ id: 3, name_bn: 'আলু', name_en: 'Potato', shortcode: null }), product({ id: 4, name_bn: 'চাল (বন্ধ)', active: false })];
    expect(search(all, 'চাল').map((p) => p.id)).toEqual([2, 1]);
    expect(search(all, 'rice mini').map((p) => p.id)).toEqual([1]);
    expect(search(all, 'CK')[0].id).toBe(2);
    expect(search(all, '  ')).toEqual([]);
});

test('scale labels and barcodes', () => {
    const label = '2100012014717';   // product 12, 1,471 g
    expect(readScaleLabel(label, '21', 'weight')).toEqual({ plu: 12, grams: 1471 });
    expect(readScaleLabel('2100012014716', '21', 'weight')).toBeNull();
    const s = { scale_prefix: '21', scale_value: 'weight' as const };
    expect(findCode(label, [product()], s)).toMatchObject({ qty: 1471 });
    expect(findCode('2100012001007', [product()], { ...s, scale_value: 'price' })).toMatchObject({ qty: 1471, amount: 10000 });
    expect(findCode('8941100', [product({ units: [unit(), unit({ id: 2, barcodes: ['8941100'] })] })], s)?.unit.id).toBe(2);
    expect(findCode('000', [product()], s)).toBeNull();
});

test('a warning above the printed or the government price', () => {
    expect(overCap(unit({ mrp: 7000, gov_price: 6500 }) as never, 6800)).toBe(6500);
    expect(overCap(unit({ mrp: 7000 }) as never, 7000)).toBeNull();
});

test('WhatsApp numbers', () => {
    for (const n of ['01711-000000', '+880 1711 000000', '০১৭১১০০০০০০', '008801711000000']) expect(phone880(n)).toBe('8801711000000');
    expect(phone880('0171')).toBeNull();
    expect(waLink('ক', null)).toBe('https://wa.me/?text=%E0%A6%95');
});
