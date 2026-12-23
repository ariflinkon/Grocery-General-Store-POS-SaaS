<?php

namespace App\Domain;

use App\Models\Batch;
use App\Models\Branch;
use App\Models\Product;
use App\Models\StockMovement;
use App\Support\Tenant;
use DateTimeInterface;
use Illuminate\Support\Collection;

/**
 * All stock goes through here, one append-only row for every change of a batch. Call it inside a transaction that holds
 * lock() on the products.
 *
 * Cost follows the real batch: taking part of a batch takes the same part of the cost that is left in it, so the parts
 * always add up to what was paid. The cost of goods sold is minus the sum of `cost` over self::SOLD.
 *
 * A bill made offline can sell more than the books know of. The rest goes to one "shortfall" batch per product with the last
 * known cost, and the next stock-in settles it: the difference between the guess and the real cost lands in a `settle` row.
 */
class StockLedger
{
    /** Movement types that make up the cost of goods sold. */
    public const SOLD = ['sale', 'sale_void', 'sale_return', 'settle'];

    /** Movement types that are a loss of the shop: broken, dried out, not found. */
    public const LOST = ['damage', 'shrink', 'audit_loss', 'audit_gain'];

    /**
     * Locks the products in one fixed order, so two bills at the same moment wait for each other instead of deadlocking.
     *
     * @param  iterable<int>  $ids
     * @return Collection<int, Product>
     */
    public function lock(iterable $ids): Collection
    {
        $ids = collect($ids)->unique()->sort()->values();
        $found = Product::query()->whereIn('id', $ids)->orderBy('id')->lockForUpdate()->get()->keyBy('id');
        if ($found->count() !== $ids->count()) {
            throw new DomainError('product_not_found', 'পণ্যটি এই দোকানে নেই।', 'This product is not in this shop.', 404);
        }

        return $found;
    }

    /** @param array{batch_no?: ?string, expiry?: ?string, mrp?: ?int} $batch */
    public function receive(Product $product, int $qty, int $cost, string $type, array $batch, array $ref): Batch
    {
        $row = Batch::create(['branch_id' => Tenant::branchId(), 'product_id' => $product->id, 'batch_no' => $batch['batch_no'] ?? null, 'expiry' => $batch['expiry'] ?? null, 'mrp' => $batch['mrp'] ?? null, 'qty_in' => $qty, 'cost_in' => $cost])->refresh();
        $this->write($product, $row, $type, $qty, $cost, $ref);
        $this->settle($product, $ref);

        return $row->refresh();
    }

    /**
     * Takes stock out, first the batch that expires first. Batches already past their date go last.
     *
     * @return array{cost: int, short: int, expiry: ?string} short: how much was not in the books
     */
    public function consume(Product $product, int $qty, string $type, array $ref, bool $allowShort = false): array
    {
        [$left, $cost, $expiry] = [$qty, 0, null];
        foreach ($this->onHand($product) as $batch) {
            if ($left === 0) {
                break;
            }
            $take = min($left, $batch->qty_on_hand);
            $part = $this->costOf($batch, $take);
            $this->write($product, $batch, $type, -$take, -$part, $ref);
            $cost += $part;
            $left -= $take;
            $date = $batch->expiry?->format('Y-m-d');
            $expiry = $expiry === null || ($date !== null && $date < $expiry) ? $date : $expiry;
        }
        if ($left > 0) {
            if (! $allowShort) {
                throw new DomainError('not_enough_stock', "“{$product->name_bn}” এত স্টকে নেই।", "There is not that much “{$product->name_bn}” in stock.", 422, ['product_id' => $product->id]);
            }
            $guess = $this->lastCost($product, $left);
            $this->write($product, $this->shortfall($product), $type, -$left, -$guess, $ref);
            $cost += $guess;
        }

        return ['cost' => $cost, 'short' => $left, 'expiry' => $expiry];
    }

    /** Takes from one chosen batch, such as goods that go back to the supplier. */
    public function consumeBatch(Product $product, Batch $batch, int $qty, string $type, array $ref): int
    {
        if ($batch->product_id !== $product->id || $qty > $batch->qty_on_hand) {
            throw new DomainError('not_enough_stock', "“{$product->name_bn}” এত স্টকে নেই।", "There is not that much “{$product->name_bn}” in stock.", 422, ['product_id' => $product->id]);
        }
        $cost = $this->costOf($batch, $qty);
        $this->write($product, $batch, $type, -$qty, -$cost, $ref);

        return $cost;
    }

    /** Puts back part of a sold line, into the batches it came from and at the cost it left with. */
    public function giveBack(Product $product, int $lineId, int $qty, string $type, array $ref): int
    {
        $rows = StockMovement::query()->where('product_id', $product->id)->where('line_id', $lineId)->whereIn('type', ['sale', 'sale_return', 'sale_void'])->orderBy('id')->get()->groupBy('batch_id');
        [$left, $cost] = [$qty, 0];
        foreach ($rows->reverse() as $batchId => $moves) {
            $out = -(int) $moves->sum('qty');
            if ($left === 0 || $out <= 0) {
                continue;
            }
            $take = min($left, $out);
            $part = Calc::mulDiv(-(int) $moves->sum('cost'), $take, $out);
            $this->write($product, Batch::query()->findOrFail($batchId), $type, $take, $part, $ref + ['line_id' => $lineId]);
            $cost += $part;
            $left -= $take;
        }
        if ($left > 0) {
            throw new DomainError('return_too_much', 'বিলে যত ছিল তার বেশি ফেরত নেওয়া যাবে না।', 'More than the bill had cannot come back.');
        }

        return $cost;
    }

    /** The books say one thing, the count another. */
    public function correct(Product $product, int $difference, array $ref): int
    {
        if ($difference < 0) {
            return -$this->consume($product, -$difference, 'audit_loss', $ref)['cost'];
        }
        $short = Batch::query()->where(['product_id' => $product->id, 'branch_id' => Tenant::branchId(), 'is_shortfall' => true])->where('qty_on_hand', '<', 0)->first();
        $total = 0;
        if ($short !== null) {
            $fill = min($difference, -$short->qty_on_hand);
            $part = -$this->costOf($short, $fill);
            $this->write($product, $short, 'audit_gain', $fill, abs($part), $ref);
            [$difference, $total] = [$difference - $fill, abs($part)];
        }
        if ($difference > 0) {
            $cost = $this->lastCost($product, $difference);
            $this->receive($product, $difference, $cost, 'audit_gain', [], $ref);
            $total += $cost;
        }

        return $total;
    }

    /**
     * To another branch: every batch keeps its number, its expiry and its cost.
     *
     * @return int what the goods had cost
     */
    public function move(Product $product, int $qty, int $toBranch, array $ref): int
    {
        [$left, $cost, $from] = [$qty, 0, Tenant::branchId()];
        foreach ($this->onHand($product) as $batch) {
            if ($left === 0) {
                break;
            }
            $take = min($left, $batch->qty_on_hand);
            $part = $this->costOf($batch, $take);
            $this->write($product, $batch, 'transfer_out', -$take, -$part, $ref);
            Tenant::inBranch($toBranch, fn () => $this->receive($product, $take, $part, 'transfer_in', ['batch_no' => $batch->batch_no, 'expiry' => $batch->expiry?->format('Y-m-d'), 'mrp' => $batch->mrp], $ref));
            $cost += $part;
            $left -= $take;
        }
        if ($left > 0) {
            throw new DomainError('not_enough_stock', "“{$product->name_bn}” এত স্টকে নেই।", "There is not that much “{$product->name_bn}” in stock.", 422, ['product_id' => $product->id, 'branch' => $from]);
        }

        return $cost;
    }

    /** @return Collection<int, int> product id => what lies in this branch, only for shops with more than one */
    public static function branchStock(?int $branchId = null): ?Collection
    {
        return Branch::query()->count() < 2 ? null
            : Batch::query()->where('branch_id', $branchId ?? Tenant::branchId())->groupBy('product_id')->selectRaw('product_id, sum(qty_on_hand) as qty')->pluck('qty', 'product_id')->map(fn ($q) => (int) $q);
    }

    /** What this much would have cost, by the newest batch with a known price. */
    public function lastCost(Product $product, int $qty): int
    {
        $last = Batch::query()->where(['product_id' => $product->id, 'is_shortfall' => false])->where('qty_in', '>', 0)->latest('id')->first();

        return $last === null ? 0 : Calc::mulDiv($last->cost_in, $qty, $last->qty_in);
    }

    /** @return Collection<int, Batch> */
    private function onHand(Product $product): Collection
    {
        return Batch::query()->where(['product_id' => $product->id, 'branch_id' => Tenant::branchId()])->where('qty_on_hand', '>', 0)
            ->orderByRaw('case when expiry is not null and expiry < ? then 1 else 0 end', [today('Asia/Dhaka')->toDateString()])
            ->orderByRaw('case when expiry is null then 1 else 0 end')->orderBy('expiry')->orderBy('id')->get();
    }

    private function costOf(Batch $batch, int $qty): int
    {
        return abs($qty) === abs($batch->qty_on_hand) ? $batch->cost_on_hand : Calc::mulDiv($batch->cost_on_hand, $qty, $batch->qty_on_hand);
    }

    private function shortfall(Product $product): Batch
    {
        return Batch::query()->firstOrCreate(['product_id' => $product->id, 'branch_id' => Tenant::branchId(), 'is_shortfall' => true])->refresh();
    }

    private function settle(Product $product, array $ref): void
    {
        $short = Batch::query()->where(['product_id' => $product->id, 'branch_id' => Tenant::branchId(), 'is_shortfall' => true])->where('qty_on_hand', '<', 0)->first();
        if ($short === null) {
            return;
        }
        foreach ($this->onHand($product) as $batch) {
            $qty = min(-$short->qty_on_hand, $batch->qty_on_hand);
            if ($qty <= 0) {
                break;
            }
            $guess = Calc::mulDiv($short->cost_on_hand, $qty, $short->qty_on_hand);
            $this->write($product, $batch, 'settle', -$qty, -$this->costOf($batch, $qty), $ref);
            $this->write($product, $short, 'settle', $qty, abs($guess), $ref);
        }
    }

    /** @param array{ref_type?: string, ref_id?: int, line_id?: int, at?: DateTimeInterface} $ref */
    private function write(Product $product, Batch $batch, string $type, int $qty, int $cost, array $ref): void
    {
        StockMovement::create([
            'branch_id' => $batch->branch_id, 'product_id' => $product->id, 'batch_id' => $batch->id, 'type' => $type, 'qty' => $qty, 'cost' => $cost,
            'ref_type' => $ref['ref_type'] ?? null, 'ref_id' => $ref['ref_id'] ?? null, 'line_id' => $ref['line_id'] ?? null,
            'user_id' => Tenant::user()->id, 'occurred_at' => $ref['at'] ?? now(),
        ]);
        $batch->forceFill(['qty_on_hand' => $batch->qty_on_hand + $qty, 'cost_on_hand' => $batch->cost_on_hand + $cost])->save();
        $product->forceFill(['stock_qty' => $product->stock_qty + $qty])->save();
    }
}
