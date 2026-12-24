import { beforeEach, expect, it, vi } from 'vitest';
import { dropLock, lockOn, setLock, tryPin } from './lock';

const kept = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
beforeEach(() => { kept.clear(); vi.useRealTimers(); });

it('opens with the right PIN only, and the PIN itself is nowhere in what is kept', async () => {
    await setLock('2580', false);
    expect(lockOn()).toBe(true);
    expect([...kept.values()].join()).not.toContain('2580');
    expect((await tryPin('1111')).ok).toBe(false);
    expect((await tryPin('2580')).ok).toBe(true);
    dropLock();
    expect(lockOn()).toBe(false);
});

it('makes guessing slow, and the right PIN waits as well', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: 1e12 });
    await setLock('2580', false);
    for (let i = 0; i < 4; i++) expect((await tryPin('0000')).wait).toBe(0);
    expect((await tryPin('0000')).wait).toBe(30_000);
    expect(await tryPin('2580')).toEqual({ ok: false, wait: 30_000 });
    vi.setSystemTime(1e12 + 30_001);
    expect((await tryPin('0000')).wait).toBe(60_000);
    vi.setSystemTime(1e12 + 100_000);
    expect((await tryPin('2580')).ok).toBe(true);
    expect((await tryPin('0000')).wait).toBe(0);
});
