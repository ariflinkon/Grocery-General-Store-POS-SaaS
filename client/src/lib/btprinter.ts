import { registerPlugin } from '@capacitor/core';
import { BleClient } from '@capacitor-community/bluetooth-le';
import { platform } from './native';

/**
 * Bluetooth printers of the phone apps. Most cheap receipt printers speak the old serial Bluetooth, which only Android lets an app
 * use (android/…/SerialPrinterPlugin.java). The low-energy ones work on both.
 */
export interface Found { address: string; name: string; kind: 'serial' | 'ble' }
interface SerialPrinter { paired(): Promise<{ devices: { address: string; name: string }[] }>; write(o: { address: string; data: string }): Promise<void>; close(): Promise<void> }
const Serial = registerPlugin<SerialPrinter>('SerialPrinter');
const b64 = (bytes: Uint8Array) => { let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(s); };

/** The printers this phone is already paired with, in its own Bluetooth settings. */
export async function paired(): Promise<Found[]> {
    return (await platform()) === 'android' ? (await Serial.paired()).devices.map((d) => ({ ...d, kind: 'serial' as const })) : [];
}

/** The phone's own list of low-energy printers nearby. */
export async function nearby(services: string[]): Promise<Found | null> {
    await BleClient.initialize({ androidNeverForLocation: true });
    const d = await BleClient.requestDevice({ optionalServices: services }).catch(() => null);
    return d && { address: d.deviceId, name: d.name ?? 'Bluetooth', kind: 'ble' };
}

export async function sendTo(p: Found): Promise<(bytes: Uint8Array) => Promise<void>> {
    if (p.kind === 'serial') return (bytes) => Serial.write({ address: p.address, data: b64(bytes) });
    await BleClient.initialize({ androidNeverForLocation: true });
    await BleClient.disconnect(p.address).catch(() => {});
    await BleClient.connect(p.address, undefined, { timeout: 8000 });
    for (const s of await BleClient.getServices(p.address)) {
        // 1800 and 1801 are about the device itself, never the paper
        if (/^0000180[01]-/.test(s.uuid)) continue;
        for (const c of s.characteristics) {
            const quick = c.properties.writeWithoutResponse;
            if (!quick && !c.properties.write) continue;
            const size = Math.max(20, Math.min(180, (await BleClient.getMtu(p.address).catch(() => 23)) - 3));
            return async (bytes) => {
                for (let i = 0; i < bytes.length; i += size) {
                    const part = new DataView(bytes.slice(i, i + size).buffer);
                    await (quick ? BleClient.writeWithoutResponse(p.address, s.uuid, c.uuid, part) : BleClient.write(p.address, s.uuid, c.uuid, part));
                    if (quick) await new Promise((r) => setTimeout(r, 8));
                }
            };
        }
    }
    throw new Error('no writable service');
}
