import { expect, test } from 'vitest';
import { readWeight } from './scale';

test('lines of common scales', () => {
    expect(readWeight('ST,GS,+  1.471 kg')).toBe(1471);
    expect(readWeight('ST,NT,   250 g')).toBe(250);
    expect(readWeight('US,GS,+  1.4 kg')).toBeNull();
    expect(readWeight('hello')).toBeNull();
});
