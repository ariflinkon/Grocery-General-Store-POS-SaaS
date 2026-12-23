/** The bytes a thermal printer understands: the receipt as rows of dots (GS v 0), a cut and a pulse for the cash drawer. */
export function rasterBytes(px: Uint8ClampedArray, width: number, height: number): Uint8Array {
    const row = Math.ceil(width / 8);
    const out: number[] = [0x1b, 0x40];
    const BAND = 128;   // small bands: cheap printers have little memory
    for (let top = 0; top < height; top += BAND) {
        const h = Math.min(BAND, height - top);
        out.push(0x1d, 0x76, 0x30, 0, row & 255, row >> 8, h & 255, h >> 8);
        for (let y = top; y < top + h; y++) {
            for (let b = 0; b < row; b++) {
                let byte = 0;
                for (let bit = 0; bit < 8; bit++) {
                    const x = b * 8 + bit;
                    const i = (y * width + x) * 4;
                    if (x < width && px[i + 3] > 127 && px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114 < 160) byte |= 128 >> bit;
                }
                out.push(byte);
            }
        }
    }
    return Uint8Array.from(out);
}
export const FEED_AND_CUT = Uint8Array.from([0x1b, 0x64, 4, 0x1d, 0x56, 1]);
export const OPEN_DRAWER = Uint8Array.from([0x1b, 0x70, 0, 25, 250]);
