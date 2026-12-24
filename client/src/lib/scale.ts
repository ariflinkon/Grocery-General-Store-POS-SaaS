import { parseScaled } from '../domain/format';
import { APP } from './native';

/** A scale on a serial cable. Most send a line such as "ST,GS,+  1.471 kg" several times a second; the last steady one counts. */
export function readWeight(line: string): number | null {
    if (/^\s*(US|OL)\b/i.test(line)) return null;   // still moving, or overloaded
    const m = /(\d+(?:\.\d+)?)\s*(kg|g)\b/i.exec(line);
    if (!m) return null;
    return m[2].toLowerCase() === 'kg' ? parseScaled(m[1], 3) : parseScaled(m[1].split('.')[0], 0);
}

let grams: number | null = null;
let connected = false;
export const scaleReady = () => connected;
export const scaleSupported = () => !APP && 'serial' in navigator;
export const weightNow = () => grams;

export async function connectScale(baudRate: number): Promise<void> {
    const port = await navigator.serial.requestPort();
    await port.open({ baudRate });
    connected = true;
    void (async () => {
        const reader = port.readable!.pipeThrough(new TextDecoderStream() as unknown as ReadableWritablePair<string, Uint8Array>).getReader();
        let rest = '';
        try {
            for (;;) {
                const { value, done } = await reader.read();
                if (done) break;
                const lines = (rest + value).split(/[\r\n]+/);
                rest = lines.pop()!.slice(-200);
                for (const l of lines) grams = readWeight(l) ?? grams;
            }
        } catch { /* unplugged */ }
        connected = false;
        grams = null;
    })();
}
