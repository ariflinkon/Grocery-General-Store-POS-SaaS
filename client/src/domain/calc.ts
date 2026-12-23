/**
 * The arithmetic of a bill, in whole paisa and whole base units (gram, millilitre, piece). The server does the same sums in
 * app/Domain/Calc.php; both are tested against resources/shared/calc-vectors.json. BigInt inside, because price × weight can
 * pass 2^53.
 */
export function mulDiv(a: number, b: number, c: number): number {
    const n = BigInt(a) * BigInt(b);
    const d = BigInt(c);
    const negative = n < 0n !== d < 0n;
    const [un, ud] = [n < 0n ? -n : n, d < 0n ? -d : d];
    const r = (2n * un + ud) / (2n * ud);
    return Number(negative ? -r : r) + 0;
}

export const lineTotal = (qty: number, price: number, factor: number) => mulDiv(qty, price, factor);
/** "100 taka of rice": the weight for a given amount. */
export const qtyForAmount = (amount: number, price: number, factor: number) => mulDiv(amount, factor, price);
export const rounding = (amount: number, roundTo: number) => (roundTo === 0 ? 0 : mulDiv(amount, 1, roundTo) * roundTo - amount);

export interface CalcLine { qty: number; price: number; factor: number; discount?: number; amount?: number | null }

export function bill(lines: CalcLine[], discount: number, roundTo: number) {
    const rows = lines.map((l) => {
        const gross = l.amount ?? lineTotal(l.qty, l.price, l.factor);
        return { gross, total: gross - (l.discount ?? 0) };
    });
    const subtotal = rows.reduce((s, r) => s + r.total, 0);
    const round = rounding(subtotal - discount, roundTo);
    const total = subtotal - discount + round;
    const nets = share(total, rows.map((r) => r.total));
    return { lines: rows.map((r, i) => ({ ...r, net: nets[i] })), subtotal, rounding: round, total };
}

/** Splits an amount by weights without losing a paisa. */
export function share(amount: number, weights: number[]): number[] {
    const sum = weights.reduce((a, b) => a + b, 0);
    let running = 0;
    let given = 0;
    return weights.map((w) => {
        running += w;
        const upTo = sum === 0 ? 0 : mulDiv(amount, running, sum);
        const part = upTo - given;
        given = upTo;
        return part;
    });
}

export const refund = (net: number, lineQty: number, before: number, qty: number) => mulDiv(net, before + qty, lineQty) - mulDiv(net, before, lineQty);
