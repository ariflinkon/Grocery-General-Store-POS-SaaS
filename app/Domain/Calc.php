<?php

namespace App\Domain;

/**
 * The arithmetic of a bill, in whole paisa and whole base units (gram, millilitre, piece).
 * client/src/domain/calc.ts does the same sums offline; both are tested against resources/shared/calc-vectors.json.
 */
final class Calc
{
    public const ROUND_TO = [0, 100, 500];

    /** a × b ÷ c, rounded half away from zero. */
    public static function mulDiv(int $a, int $b, int $c): int
    {
        $n = $a * $b;
        $sign = ($n < 0) !== ($c < 0) ? -1 : 1;
        [$n, $c] = [abs($n), abs($c)];

        return $sign * intdiv(2 * $n + $c, 2 * $c);
    }

    public static function lineTotal(int $qty, int $price, int $factor): int
    {
        return self::mulDiv($qty, $price, $factor);
    }

    /** "100 taka of rice": the weight for a given amount. */
    public static function qtyForAmount(int $amount, int $price, int $factor): int
    {
        return self::mulDiv($amount, $factor, $price);
    }

    public static function rounding(int $amount, int $roundTo): int
    {
        return $roundTo === 0 ? 0 : self::mulDiv($amount, 1, $roundTo) * $roundTo - $amount;
    }

    /**
     * @param  list<array{qty: int, price: int, factor: int, discount?: int, amount?: int|null}>  $lines  amount: the total asked for ("100 taka of …")
     * @return array{lines: list<array{gross: int, total: int, net: int}>, subtotal: int, rounding: int, total: int}
     */
    public static function bill(array $lines, int $discount, int $roundTo): array
    {
        $out = [];
        $subtotal = 0;
        foreach ($lines as $line) {
            $gross = $line['amount'] ?? self::lineTotal($line['qty'], $line['price'], $line['factor']);
            $total = $gross - ($line['discount'] ?? 0);
            $subtotal += $total;
            $out[] = ['gross' => $gross, 'total' => $total, 'net' => 0];
        }
        $rounding = self::rounding($subtotal - $discount, $roundTo);
        $payable = $subtotal - $discount + $rounding;
        foreach (self::share($payable, array_column($out, 'total')) as $i => $net) {
            $out[$i]['net'] = $net;
        }

        return ['lines' => $out, 'subtotal' => $subtotal, 'rounding' => $rounding, 'total' => $payable];
    }

    /**
     * Splits an amount by weights without losing a paisa.
     *
     * @param  list<int>  $weights
     * @return list<int>
     */
    public static function share(int $amount, array $weights): array
    {
        $sum = array_sum($weights);
        [$running, $given, $parts] = [0, 0, []];
        foreach ($weights as $weight) {
            $running += $weight;
            $upTo = $sum === 0 ? 0 : self::mulDiv($amount, $running, $sum);
            $parts[] = $upTo - $given;
            $given = $upTo;
        }

        return $parts;
    }

    /** What to give back for $qty of a line, when $before of it came back already. All parts together are exactly $net. */
    public static function refund(int $net, int $lineQty, int $before, int $qty): int
    {
        return self::mulDiv($net, $before + $qty, $lineQty) - self::mulDiv($net, $before, $lineQty);
    }
}
