import v from '@shared/calc-vectors.json';
import { expect, test } from 'vitest';
import * as c from './calc';

test.each(v.lineTotal)('line: $name', (x) => expect(c.lineTotal(x.qty, x.price, x.factor)).toBe(x.expect));
test.each(v.qtyForAmount)('weight: $name', (x) => expect(c.qtyForAmount(x.amount, x.price, x.factor)).toBe(x.expect));
test.each(v.bill)('bill: $name', (x) => {
    const b = c.bill(x.lines as c.CalcLine[], x.discount, x.roundTo);
    expect({ subtotal: b.subtotal, rounding: b.rounding, total: b.total, nets: b.lines.map((l) => l.net) }).toEqual(x.expect);
});
test.each(v.refund)('refund: $name', (x) => {
    let before = 0;
    x.steps.forEach((qty, i) => { expect(c.refund(x.net, x.qty, before, qty)).toBe(x.expect[i]); before += qty; });
});
