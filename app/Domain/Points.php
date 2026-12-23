<?php

namespace App\Domain;

use App\Models\Customer;
use App\Models\PointEntry;
use App\Models\Sale;
use App\Support\Tenant;

/** Points for regular customers. They are earned on what was really paid for and used like money, one whole point at a time. */
class Points
{
    public static function on(): bool
    {
        return Tenant::shop()->setting('points') && (Tenant::shop()->plan?->has('loyalty') ?? false);
    }

    public function balance(int $customerId): int
    {
        return (int) PointEntry::query()->where('customer_id', $customerId)->sum('points');
    }

    public function check(array $payments, ?Customer $customer): void
    {
        $amount = (int) collect($payments)->where('method', 'points')->sum('amount');
        if ($amount === 0) {
            return;
        }
        $value = (int) Tenant::shop()->setting('point_value');
        if (! self::on() || $customer === null || $value < 1 || $amount % $value !== 0) {
            throw new DomainError('points_invalid', 'পয়েন্ট দিয়ে এই টাকা দেওয়া যাবে না।', 'Points cannot pay this amount.');
        }
        Customer::query()->whereKey($customer->id)->lockForUpdate()->first();
        if (intdiv($amount, $value) > $this->balance($customer->id)) {
            throw new DomainError('points_short', "{$customer->name}-এর এত পয়েন্ট নেই।", "{$customer->name} does not have that many points.");
        }
    }

    public function forSale(Sale $sale, array $payments): void
    {
        if ($sale->customer_id === null) {
            return;
        }
        $used = (int) collect($payments)->where('method', 'points')->sum('amount');
        $used > 0 && $this->write($sale->customer_id, 'use', -intdiv($used, (int) Tenant::shop()->setting('point_value')), 'sale', $sale->id);
        self::on() && $this->write($sale->customer_id, 'earn', intdiv($sale->total - $used, max(1, (int) Tenant::shop()->setting('point_per'))), 'sale', $sale->id);
    }

    /** Everything the bill did to the points, undone. */
    public function undo(Sale $sale): void
    {
        $sum = (int) PointEntry::query()->where(['ref_type' => 'sale', 'ref_id' => $sale->id])->sum('points');
        $sale->customer_id !== null && $this->write($sale->customer_id, 'void', -$sum, 'sale', $sale->id);
    }

    /** What came back earned nothing. Earned points shrink with the part of the bill that is left. */
    public function returned(Sale $sale, int $returnId, int $returnedBefore, int $amount): void
    {
        $earned = (int) PointEntry::query()->where(['ref_type' => 'sale', 'ref_id' => $sale->id, 'type' => 'earn'])->sum('points');
        if ($sale->customer_id !== null && $earned > 0 && $sale->total > 0) {
            $this->write($sale->customer_id, 'return', -Calc::refund($earned, $sale->total, $returnedBefore, $amount), 'sale_return', $returnId);
        }
    }

    public function write(int $customerId, string $type, int $points, ?string $refType = null, ?int $refId = null, ?string $note = null): void
    {
        $points !== 0 && PointEntry::create(['customer_id' => $customerId, 'type' => $type, 'points' => $points, 'ref_type' => $refType, 'ref_id' => $refId, 'note' => $note, 'user_id' => Tenant::user()->id]);
    }
}
