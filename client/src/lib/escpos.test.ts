import { expect, test } from 'vitest';
import { rasterBytes } from './escpos';

test('dots become bits, dark ones on, in bands', () => {
    const [w, h] = [10, 130];
    const px = new Uint8ClampedArray(w * h * 4).fill(255);
    for (const [x, y] of [[0, 0], [9, 0], [3, 129]]) px.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 3);
    const out = rasterBytes(px, w, h);
    expect([...out.slice(0, 12)]).toEqual([0x1b, 0x40, 0x1d, 0x76, 0x30, 0, 2, 0, 128, 0, 0b10000000, 0b01000000]);
    expect(out.length).toBe(2 + 8 + 128 * 2 + 8 + 2 * 2);
    expect([...out.slice(-2)]).toEqual([0b00010000, 0]);
});
