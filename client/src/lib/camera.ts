import { nativeScan } from './native';

/** Reads barcodes with the camera: the browser's own reader where there is one, else ZXing, loaded only when needed. */
export async function scanWith(video: HTMLVideoElement, found: (code: string) => void): Promise<() => void> {
    const phone = await nativeScan(found);
    if (phone) return phone;
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } });
    video.srcObject = stream;
    await video.play();
    let over = false;
    let stopReader = () => {};
    const Native = (globalThis as { BarcodeDetector?: { new (o: object): { detect(v: HTMLVideoElement): Promise<{ rawValue: string }[]> }; getSupportedFormats(): Promise<string[]> } }).BarcodeDetector;
    const formats = Native ? await Native.getSupportedFormats().catch(() => []) : [];
    if (Native && formats.includes('ean_13')) {
        const reader = new Native({ formats: formats.filter((f) => ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf'].includes(f)) });
        const look = async () => {
            if (over) return;
            const hit = (await reader.detect(video).catch(() => []))[0];
            if (hit) found(hit.rawValue);
            setTimeout(look, 120);
        };
        void look();
    } else {
        const { BrowserMultiFormatOneDReader } = await import('@zxing/browser');
        const controls = await new BrowserMultiFormatOneDReader().decodeFromVideoElement(video, (r) => { if (r && !over) found(r.getText()); });
        stopReader = () => controls.stop();
    }
    return () => { over = true; stopReader(); stream.getTracks().forEach((track) => track.stop()); };
}
