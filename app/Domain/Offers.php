<?php

namespace App\Domain;

use App\Models\Offer;
use Illuminate\Support\Carbon;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

/**
 * What the running offers take off a bill. client/src/domain/offers.ts does the same offline; both are tested against
 * resources/shared/offer-vectors.json. A line belongs to one offer at most: combos first, then free goods, then taka off,
 * then percent, and among equals the older offer.
 */
final class Offers
{
    public const KINDS = ['bundle', 'free', 'less', 'percent'];

    /** Offers a bill of this moment could use. An ended one still counts for bills made before it ended. */
    public static function at(\DateTimeInterface $at, bool $member): Collection
    {
        $day = Carbon::instance($at)->setTimezone('Asia/Dhaka')->toDateString();

        return Offer::query()->where('starts_on', '<=', $day)->where(fn ($q) => $q->whereNull('ends_on')->orWhere('ends_on', '>=', $day))
            ->where(fn ($q) => $q->whereNull('ended_at')->orWhere('ended_at', '>=', $at))->when(! $member, fn ($q) => $q->where('members_only', false))->orderBy('id')->get();
    }

    /**
     * @param  list<array{product_id: int, category: ?string, qty: int, price: int, factor: int, amount: ?int, at_list: bool}>  $lines  at_list: sold at the shop's own price
     * @param  iterable<array{id: int, kind: string, rule: array}>  $offers
     * @return list<array{off: int, offer_id: ?int}>
     */
    public static function apply(array $lines, iterable $offers): array
    {
        $out = array_fill(0, count($lines), ['off' => 0, 'offer_id' => null]);
        $gross = array_map(fn ($l) => $l['amount'] ?? Calc::lineTotal($l['qty'], $l['price'], $l['factor']), $lines);
        $open = function (int $n) use ($lines, &$out) {
            return $lines[$n]['at_list'] && $out[$n]['offer_id'] === null;
        };
        $sorted = collect($offers)->sortBy(fn ($o) => [array_search($o['kind'], self::KINDS, true), $o['id']])->values();
        foreach ($sorted as $o) {
            $rule = $o['rule'];
            if ($o['kind'] === 'bundle' || $o['kind'] === 'free') {
                // How much of each product one set needs, and which free line carries it.
                $needs = $o['kind'] === 'bundle' ? $rule['items'] : ($rule['product_id'] === $rule['free_product_id']
                    ? [['product_id' => $rule['product_id'], 'qty' => $rule['qty'] + $rule['free_qty']]]
                    : [['product_id' => $rule['product_id'], 'qty' => $rule['qty']], ['product_id' => $rule['free_product_id'], 'qty' => $rule['free_qty']]]);
                $at = [];
                $sets = PHP_INT_MAX;
                foreach ($needs as $need) {
                    $n = collect(array_keys($lines))->first(fn ($n) => $lines[$n]['product_id'] === $need['product_id'] && $lines[$n]['amount'] === null && $open($n) && ! in_array($n, $at, true) && $lines[$n]['qty'] >= $need['qty']);
                    if ($n === null) {
                        continue 2;
                    }
                    $at[] = $n;
                    $sets = min($sets, intdiv($lines[$n]['qty'], $need['qty']));
                }
                $sets = isset($rule['max']) ? min($sets, $rule['max']) : $sets;
                if ($o['kind'] === 'bundle') {
                    $worth = array_map(fn ($n, $need) => Calc::lineTotal($need['qty'] * $sets, $lines[$n]['price'], $lines[$n]['factor']), $at, $needs);
                    $off = array_sum($worth) - $rule['price'] * $sets;
                    if ($off <= 0) {
                        continue;
                    }
                    foreach (Calc::share($off, $worth) as $k => $part) {
                        $out[$at[$k]] = ['off' => min($part, $gross[$at[$k]]), 'offer_id' => $o['id']];
                    }
                } else {
                    foreach ($at as $n) {
                        $out[$n]['offer_id'] = $o['id'];
                    }
                    $n = end($at);
                    $out[$n]['off'] = min($gross[$n], Calc::lineTotal($rule['free_qty'] * $sets, $lines[$n]['price'], $lines[$n]['factor']));
                }

                continue;
            }
            foreach ($lines as $n => $line) {
                $fits = match (true) {
                    ! empty($rule['product_ids']) => in_array($line['product_id'], $rule['product_ids'], true),
                    ! empty($rule['category']) => $line['category'] === $rule['category'],
                    default => true,
                };
                if (! $fits || ! $open($n) || $line['qty'] < ($rule['min_qty'] ?? 0)) {
                    continue;
                }
                $off = $o['kind'] === 'percent' ? Calc::mulDiv($gross[$n], $rule['bp'], 10000) : Calc::mulDiv($line['qty'], $rule['off'], $rule['per']);
                $off = min($off, $gross[$n]);
                $off > 0 && $out[$n] = ['off' => $off, 'offer_id' => $o['id']];
            }
        }

        return $out;
    }
}
