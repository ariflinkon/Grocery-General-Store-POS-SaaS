import { expect, test } from 'vitest';
import { oldBook } from './oldbook';

test('finds name, mobile and due in a list with a heading and serial numbers', () => {
    expect(oldBook([['নং', 'নাম', 'মোবাইল', 'ঠিকানা', 'বাকি'], ['১', 'জামাল', '০১৭১১০০০০০১', 'মসজিদ গলি', '১,২৫০'], ['২', 'সালমা', '1811000002', '', '300.50']])).toEqual([
        { name: 'জামাল', phone: '01711000001', address: 'মসজিদ গলি', due: 125000 }, { name: 'সালমা', phone: '01811000002', address: '', due: 30050 },
    ]);
});
test('a plain list of names and dues', () => {
    expect(oldBook([['করিম', '500'], ['রহিম', '70']])).toEqual([{ name: 'করিম', phone: '', address: '', due: 50000 }, { name: 'রহিম', phone: '', address: '', due: 7000 }]);
});
