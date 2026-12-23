<?php

namespace App\Domain;

use App\Models\Batch;
use App\Models\Product;
use App\Models\PurchaseItem;
use App\Models\Supplier;
use App\Models\SupplierClaim;
use App\Models\SupplierClaimItem;
use App\Models\SupplierEntry;
use App\Support\Audit;
use App\Support\Tenant;
use Illuminate\Support\Facades\DB;

/** Suppliers: what is owed to them, goods that go back, and what to order next. */
class Supply
{
    public function __construct(private StockLedger $stock, private CashBook $cash) {}

    /** Paying more than is owed is an advance for the next delivery. */
    public function pay(int $supplierId, array $data): void
    {
        DB::transaction(function () use ($supplierId, $data) {
            $supplier = Supplier::query()->whereKey($supplierId)->lockForUpdate()->firstOrFail();
            if (SupplierEntry::query()->where('uuid', $data['uuid'])->exists()) {
                return;
            }
            $entry = SupplierEntry::create(['uuid' => $data['uuid'], 'supplier_id' => $supplier->id, 'type' => 'payment', 'amount' => -$data['amount'], 'note' => $data['note'] ?? null, 'user_id' => Tenant::user()->id, 'occurred_at' => now()]);
            $this->cash->post($data['method'], 'purchase', -$data['amount'], ['ref_type' => 'supplier_entry', 'ref_id' => $entry->id, 'note' => $supplier->name]);
        });
    }

    /** The goods leave the shelf now. What the supplier gives for them is known later. */
    public function claim(array $data): SupplierClaim
    {
        return DB::transaction(function () use ($data) {
            if ($known = SupplierClaim::query()->where('uuid', $data['uuid'])->first()) {
                return $known;
            }
            $batches = Batch::query()->whereIn('id', array_column($data['items'], 'batch_id'))->get()->keyBy('id');
            $products = $this->stock->lock($batches->pluck('product_id'));
            $claim = SupplierClaim::create(['uuid' => $data['uuid'], 'branch_id' => Tenant::branchId(), 'supplier_id' => Supplier::query()->findOrFail($data['supplier_id'])->id, 'reason' => $data['reason'], 'note' => $data['note'] ?? null, 'cost' => 0, 'user_id' => Tenant::user()->id]);
            $total = 0;
            foreach ($data['items'] as $item) {
                $batch = $batches[$item['batch_id']]?->refresh() ?? throw new DomainError('batch_not_found', 'এই ব্যাচটি পাওয়া যায়নি।', 'This batch was not found.', 404);
                $cost = $this->stock->consumeBatch($products[$batch->product_id], $batch, $item['qty'], 'claim_out', ['ref_type' => 'supplier_claim', 'ref_id' => $claim->id]);
                SupplierClaimItem::create(['supplier_claim_id' => $claim->id, 'product_id' => $batch->product_id, 'batch_id' => $batch->id, 'qty' => $item['qty'], 'cost' => $cost]);
                $total += $cost;
            }
            $claim->update(['cost' => $total]);
            Audit::log('supplier.claim', (string) $claim->id, ['cost' => $total]);

            return $claim;
        }, 3);
    }

    /** credit: less to pay them. cash: money back. goods: the same goods fresh. none: they refused, and it is the shop's loss. */
    public function settle(SupplierClaim $claim, array $data): SupplierClaim
    {
        return DB::transaction(function () use ($claim, $data) {
            $claim = SupplierClaim::query()->with('items')->whereKey($claim->id)->lockForUpdate()->firstOrFail();
            if ($claim->settled_at !== null) {
                return $claim;
            }
            $ref = ['ref_type' => 'supplier_claim', 'ref_id' => $claim->id];
            $amount = match ($data['by']) {
                'none' => 0, 'goods' => $claim->cost, default => $data['amount'] ?? 0
            };
            if ($data['by'] === 'credit' && $amount > 0) {
                SupplierEntry::create(['supplier_id' => $claim->supplier_id, 'type' => 'claim', 'amount' => -$amount, 'user_id' => Tenant::user()->id, 'occurred_at' => now()] + $ref);
            } elseif ($data['by'] === 'cash' && $amount > 0) {
                $this->cash->post('cash', 'claim', $amount, $ref);
            } elseif ($data['by'] === 'goods') {
                $products = $this->stock->lock($claim->items->pluck('product_id'));
                foreach ($claim->items as $item) {
                    $this->stock->receive($products[$item->product_id]->refresh(), $item->qty, $item->cost, 'claim_in', ['expiry' => $data['expiry'][$item->id] ?? null], $ref);
                }
            }
            $claim->update(['settled_by' => $data['by'], 'settled_amount' => $amount, 'settled_at' => now()]);

            return $claim;
        }, 3);
    }

    /** What is running low, whom it was last bought from, and as much as last time. */
    public function suggest(): array
    {
        $low = Product::query()->with('units')->where('active', true)->where('low_stock', '>', 0)->whereColumn('stock_qty', '<=', 'low_stock')->get();
        $last = PurchaseItem::query()->whereIn('id', PurchaseItem::query()->whereIn('product_id', $low->pluck('id'))->groupBy('product_id')->selectRaw('max(id)'))->with(['unit', 'purchase'])->get()->keyBy('product_id');

        return $low->map(function (Product $p) use ($last) {
            $before = $last[$p->id] ?? null;
            $unit = $before?->unit ?? $p->units->where('active', true)->sortByDesc('factor')->first();
            $want = $before !== null ? $before->qty : max($unit->factor, 2 * $p->low_stock - $p->stock_qty);

            return ['product_id' => $p->id, 'unit_id' => $unit->id, 'qty' => intdiv($want + $unit->factor - 1, $unit->factor) * $unit->factor, 'supplier_id' => $before?->purchase->supplier_id];
        })->values()->all();
    }
}
