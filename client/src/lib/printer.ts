import { FEED_AND_CUT, OPEN_DRAWER, rasterBytes } from './escpos';
import { t } from './i18n';
import type { Found } from './btprinter';
import { APP, bluetoothPrinters, printHtml } from './native';

export type Way = 'browser' | 'usb' | 'serial' | 'bluetooth';
const KEY = 'mudi:printer';
export interface PrinterChoice { way: Way; name: string | null; drawer: boolean; auto: boolean; at?: Found }
export const choice = (): PrinterChoice => ({ way: 'browser', name: null, drawer: false, auto: false, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') });
export const choose = (c: PrinterChoice) => localStorage.setItem(KEY, JSON.stringify(c));

/** Only what this browser can really do is offered. */
export const ways = (): Way[] => APP ? ['browser', 'bluetooth'] : ['browser', ...('usb' in navigator ? ['usb' as const] : []), ...('serial' in navigator ? ['serial' as const] : []), ...('bluetooth' in navigator ? ['bluetooth' as const] : [])];

type Send = (bytes: Uint8Array) => Promise<void>;
let open: { way: Way; send: Send } | null = null;

// Services of the common low-energy receipt printers.
export const BLE = ['000018f0-0000-1000-8000-00805f9b34fb', '0000ff00-0000-1000-8000-00805f9b34fb', '49535343-fe7d-4ae5-8fa9-9fafd205e455', 'e7810a71-73ae-499d-8c15-faa9aef0c3f2'];

async function usb(ask: boolean): Promise<{ send: Send; name: string } | null> {
    const device = ask ? await navigator.usb.requestDevice({ filters: [{ classCode: 7 }] }) : (await navigator.usb.getDevices())[0];
    if (!device) return null;
    await device.open();
    if (!device.configuration) await device.selectConfiguration(1);
    for (const face of device.configuration!.interfaces) {
        const alt = face.alternates.find((a) => a.interfaceClass === 7);
        const out = alt?.endpoints.find((e) => e.direction === 'out');
        if (!out) continue;
        await device.claimInterface(face.interfaceNumber);
        return { name: device.productName ?? 'USB', send: async (b) => { await device.transferOut(out.endpointNumber, b as BufferSource); } };
    }
    throw new Error('no printer interface');
}

async function serial(ask: boolean): Promise<{ send: Send; name: string } | null> {
    const port = ask ? await navigator.serial.requestPort() : (await navigator.serial.getPorts())[0];
    if (!port) return null;
    if (!port.writable) await port.open({ baudRate: 9600 });
    return { name: 'Serial', send: async (b) => { const w = port.writable!.getWriter(); try { await w.write(b); } finally { w.releaseLock(); } } };
}

async function bluetooth(ask: boolean): Promise<{ send: Send; name: string } | null> {
    if (!ask) return null;   // the browser wants a tap for every new connection
    const device = await navigator.bluetooth.requestDevice({ filters: BLE.map((s) => ({ services: [s] })), optionalServices: BLE });
    const server = await device.gatt!.connect();
    for (const service of await server.getPrimaryServices()) {
        for (const c of await service.getCharacteristics()) {
            if (!c.properties.write && !c.properties.writeWithoutResponse) continue;
            return { name: device.name ?? 'Bluetooth', send: async (b) => {
                if (!device.gatt!.connected) throw new Error('disconnected');
                for (let i = 0; i < b.length; i += 180) {
                    const part = b.slice(i, i + 180);
                    await (c.properties.writeWithoutResponse ? c.writeValueWithoutResponse(part) : c.writeValueWithResponse(part));
                    await new Promise((r) => setTimeout(r, 8));
                }
            } };
        }
    }
    throw new Error('no writable service');
}

export async function connect(way: Way, ask: boolean): Promise<string | null> {
    if (way === 'browser') { open = null; return null; }
    const got = await { usb, serial, bluetooth }[way](ask);
    open = got && { way, send: got.send };
    return got?.name ?? null;
}

const lost = () => t('প্রিন্টার পাওয়া যাচ্ছে না। চালু আছে কিনা দেখুন, তারপর সেটিংস থেকে আবার যুক্ত করুন।', 'The printer was not found. Check that it is on, then connect it again in Settings.');

/** Another printer was chosen. */
export const forget = () => { open = null; };

async function sender(): Promise<Send> {
    const { way, at } = choice();
    if (APP && way === 'bluetooth' && at) {        // the phone may connect again without asking
        open ??= { way, send: await (await bluetoothPrinters()).sendTo(at).catch(() => { throw new Error(lost()); }) };
        return open.send;
    }
    if (open?.way !== way && !(await connect(way, false).catch(() => null))) throw new Error(lost());
    return open!.send;
}

/** Prints a picture and, for a cash bill, opens the drawer. */
export async function printCanvas(canvas: HTMLCanvasElement, mm: number, drawer = false): Promise<void> {
    const c = choice();
    if (c.way === 'browser') return printPage(`<img src="${canvas.toDataURL('image/png')}" style="width:${mm - 8}mm;display:block;margin:0 auto">`, `@page{size:${mm}mm auto;margin:2mm 0}`);
    const send = await sender();
    try {
        await send(rasterBytes(canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height));
        await send(FEED_AND_CUT);
        if (drawer && c.drawer) await send(OPEN_DRAWER);
    } catch (e) {
        open = null;
        throw e;
    }
}
export const openDrawer = async () => (await sender())(OPEN_DRAWER);

/** Prints a page of its own, without the app around it. The fonts of the app are copied into it. */
export function printPage(html: string, css: string): Promise<void> {
    if (APP) return printHtml(html, css);
    return new Promise((done) => {
        const frame = document.createElement('iframe');
        frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
        document.body.append(frame);
        const doc = frame.contentDocument!;
        const styles = [...document.querySelectorAll('link[rel=stylesheet],style')].map((n) => (n instanceof HTMLLinkElement ? `<link rel="stylesheet" href="${n.href}">` : n.outerHTML)).join('');
        doc.open();
        doc.write(`<!doctype html><html><head>${styles}<style>html,body{margin:0;background:#fff!important;height:auto;overflow:visible}${css}</style></head><body class="print">${html}</body></html>`);
        doc.close();
        const go = async () => {
            await Promise.all([doc.fonts.ready, ...[...doc.images].map((i) => i.decode().catch(() => {}))]);
            const win = frame.contentWindow!;
            let over = false;
            const end = () => { if (over) return; over = true; setTimeout(() => frame.remove(), 500); done(); };
            win.addEventListener('afterprint', end);
            win.print();
            setTimeout(end, 60_000);
        };
        if (doc.readyState === 'complete') void go(); else frame.addEventListener('load', () => void go(), { once: true });
    });
}
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
