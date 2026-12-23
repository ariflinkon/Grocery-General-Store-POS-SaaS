<?php

namespace App\Domain;

use App\Models\Batch;
use App\Models\Branch;
use App\Models\Product;
use App\Models\ProductUnit;
use App\Models\Purchase;
use App\Models\PurchaseItem;
use App\Models\StockDocument;
use App\Models\Supplier;
use App\Models\SupplierEntry;
use App\Services\Notices;
use App\Support\Audit;
use App\Support\Show;
use App\Support\Tenant;
use Illuminate\Support\Facades\DB;

/** Goods that come in, and everything that changes stock without a customer: opening stock, repacking, loss and counting. */
class StockIn
{
    public function __construct(private StockLedger $stock, private CashBook $cash, private Catalog $catalog, private Notices $notices) {}

    /** Free goods spread the cost: 12 pieces for 600 and 1 free makes 13 pieces of 46.15. */
    public function purchase(array $data): Purchase
    {
        return DB::transaction(function () use ($data) {
            if ($known = Purchase::query()->where('uuid', $data['uuid'])->first()) {
                return $known;
            }
            $supplier = $this->supplier($data['supplier'] ?? null);
            $total = array_sum(array_column($data['items'], 'cost'));
            if ($data['paid'] > $total) {
                throw new DomainError('paid_too_much', 'মালের দামের চেয়ে বেশি টাকা লেখা হয়েছে।', 'More was paid than the goods cost.');
            }
            if ($data['paid'] < $total && $supplier === null) {
                throw new DomainError('supplier_needed', 'বাকিতে মাল তুললে কার কাছ থেকে নিলেন লিখুন।', 'Name the supplier when part of it is unpaid.');
            }
            $products = $this->stock->lock(array_column($data['items'], 'product_id'));
            $units = ProductUnit::query()->whereIn('product_id', $products->keys())->get()->keyBy('id');
            $purchase = Purchase::create(['uuid' => $data['uuid'], 'branch_id' => Tenant::branchId(), 'supplier_id' => $supplier?->id, 'invoice_no' => $data['invoice_no'] ?? null,
                'total' => $total, 'paid' => $data['paid'], 'paid_from' => $data['paid'] > 0 ? $data['paid_from'] : null, 'user_id' => Tenant::user()->id, 'purchased_at' => now()]);
            $ref = ['ref_type' => 'purchase', 'ref_id' => $purchase->id];
            foreach ($data['items'] as $item) {
                $product = $products[$item['product_id']];
                $unit = $units[$item['unit_id']] ?? null;
                if ($unit?->product_id !== $product->id) {
                    throw new DomainError('unit_not_found', 'পণ্যের এই মাপটি পাওয়া যায়নি।', 'This unit of the product was not found.');
                }
                $free = $item['free_qty'] ?? 0;
                $batch = $this->stock->receive($product, $item['qty'] + $free, $item['cost'], 'purchase', $item, $ref);
                PurchaseItem::create(['purchase_id' => $purchase->id, 'product_id' => $product->id, 'product_unit_id' => $unit->id, 'batch_id' => $batch->id, 'qty' => $item['qty'], 'free_qty' => $free, 'cost' => $item['cost']]);
                if (isset($item['retail'])) {
                    $this->catalog->setPrice($units->firstWhere(fn (ProductUnit $u) => $u->product_id === $product->id && $u->is_default) ?? $unit, ['retail' => $item['retail']]);
                }
            }
            if ($supplier !== null) {
                SupplierEntry::create(['supplier_id' => $supplier->id, 'type' => 'purchase', 'amount' => $total, 'user_id' => Tenant::user()->id, 'occurred_at' => now()] + $ref);
                $data['paid'] > 0 && SupplierEntry::create(['supplier_id' => $supplier->id, 'type' => 'payment', 'amount' => -$data['paid'], 'user_id' => Tenant::user()->id, 'occurred_at' => now()] + $ref);
            }
            $data['paid'] > 0 && $this->cash->post($data['paid_from'], 'purchase', -$data['paid'], $ref);

            return $purchase;
        }, 3);
    }

    /** A sack becomes packets. The packets carry the cost of what was used, dust included, and of the bags. */
    public function repack(array $data): StockDocument
    {
        return $this->document($data['uuid'], 'repack', $data['note'] ?? null, function (StockDocument $doc) use ($data) {
            $products = $this->stock->lock([$data['from_product_id'], $data['to_product_id']]);
            [$from, $to] = [$products[$data['from_product_id']], $products[$data['to_product_id']]];
            $ref = ['ref_type' => 'stock_document', 'ref_id' => $doc->id];
            $used = $this->stock->consume($from, $data['from_qty'], 'repack_out', $ref);
            $extra = $data['extra_cost'] ?? 0;
            $this->stock->receive($to, $data['to_qty'], $used['cost'] + $extra, 'repack_in', ['expiry' => $data['expiry'] ?? $used['expiry']], $ref);
            $extra > 0 && $this->cash->post('cash', 'expense', -$extra, $ref + ['note' => 'প্যাকেট খরচ']);

            return ['from' => $from->name_bn, 'to' => $to->name_bn, 'from_qty' => $data['from_qty'], 'to_qty' => $data['to_qty'], 'cost' => $used['cost'] + $extra];
        });
    }

    /** @param 'damage'|'shrink' $type */
    public function loss(array $data, string $type): StockDocument
    {
        return $this->document($data['uuid'], $type, $data['reason'] ?? null, function (StockDocument $doc) use ($data, $type) {
            $product = $this->stock->lock([$data['product_id']])[$data['product_id']];
            $used = $this->stock->consume($product, $data['qty'], $type, ['ref_type' => 'stock_document', 'ref_id' => $doc->id]);

            return ['product' => $product->name_bn, 'base' => $product->base, 'qty' => $data['qty'], 'cost' => $used['cost']];
        });
    }

    /** The counted quantity becomes the stock. The difference is kept as a loss or a find. */
    public function audit(array $data): StockDocument
    {
        return $this->document($data['uuid'], 'audit', $data['note'] ?? null, function (StockDocument $doc) use ($data) {
            $products = $this->stock->lock(array_column($data['items'], 'product_id'));
            $here = StockLedger::branchStock();
            $rows = [];
            foreach ($data['items'] as $item) {
                $product = $products[$item['product_id']];
                $difference = $item['counted'] - ($here === null ? $product->stock_qty : ($here[$product->id] ?? 0));
                $cost = $difference === 0 ? 0 : $this->stock->correct($product, $difference, ['ref_type' => 'stock_document', 'ref_id' => $doc->id]);
                $rows[] = ['product' => $product->name_bn, 'base' => $product->base, 'counted' => $item['counted'], 'difference' => $difference, 'cost' => $cost];
            }

            return ['items' => $rows];
        });
    }

    /** Goods for another branch of the shop. They are there at once: whoever brings them counts them there. */
    public function transfer(array $data): StockDocument
    {
        $to = Branch::query()->findOrFail($data['to_branch_id']);
        if ($to->id === Tenant::branchId()) {
            throw new DomainError('same_branch', 'অন্য ব্রাঞ্চ বাছুন।', 'Choose another branch.');
        }

        return $this->document($data['uuid'], 'transfer', $data['note'] ?? null, function (StockDocument $doc) use ($data, $to) {
            $products = $this->stock->lock(array_column($data['items'], 'product_id'));
            $rows = array_map(function (array $item) use ($products, $to, $doc) {
                $product = $products[$item['product_id']];

                return ['product' => $product->name_bn, 'base' => $product->base, 'qty' => $item['qty'], 'cost' => $this->stock->move($product, $item['qty'], $to->id, ['ref_type' => 'stock_document', 'ref_id' => $doc->id])];
            }, $data['items']);

            return ['from' => Branch::query()->find(Tenant::branchId())->name, 'to' => $to->name, 'items' => $rows];
        });
    }

    /** What was on the shelf when the shop started with this app. */
    public function opening(Product $product, int $qty, int $cost, array $batch): Batch
    {
        return DB::transaction(function () use ($product, $qty, $cost, $batch) {
            $product = $this->stock->lock([$product->id])[$product->id];

            return $this->stock->receive($product, $qty, $cost, 'opening', $batch, []);
        });
    }

    private function document(string $uuid, string $type, ?string $reason, callable $do): StockDocument
    {
        return DB::transaction(function () use ($uuid, $type, $reason, $do) {
            if ($known = StockDocument::query()->where('uuid', $uuid)->first()) {
                return $known;
            }
            $doc = StockDocument::create(['uuid' => $uuid, 'branch_id' => Tenant::branchId(), 'type' => $type, 'reason' => $reason, 'user_id' => Tenant::user()->id]);
            $doc->update(['meta' => $do($doc)]);
            Audit::log("stock.$type", (string) $doc->id);
            $this->tellOwner($doc);

            return $doc;
        }, 3);
    }

    private function tellOwner(StockDocument $doc): void
    {
        $names = ['damage' => ['নষ্ট মাল লেখা হয়েছে', 'Damage written'], 'shrink' => ['ওজন ঘাটতি লেখা হয়েছে', 'Weight loss written'], 'audit' => ['গুনে স্টক বদলানো হয়েছে', 'Stock changed after a count']];
        $items = collect($doc->meta['items'] ?? [$doc->meta])->filter(fn ($i) => ($i['difference'] ?? 1) !== 0);
        if (! isset($names[$doc->type]) || $items->isEmpty()) {
            return;
        }
        $this->notices->byStaff('stock', $names[$doc->type], Show::pair(fn (Show $s) => $items->take(5)->map(fn ($i) => $i['product'].' '.$s->amount($i['difference'] ?? -$i['qty'], $i['base']))->implode(', ')
            .($items->count() > 5 ? $s->t(' ও আরও '.$s->digits($items->count() - 5).'টি', ' and '.($items->count() - 5).' more') : '').'. '.Tenant::user()->name), 'stock/log');
    }

    private function supplier(?array $data): ?Supplier
    {
        return match (true) {
            $data === null => null,
            isset($data['id']) => Supplier::query()->findOrFail($data['id']),
            default => Supplier::query()->firstOrCreate(['name' => $data['name']], ['phone' => $data['phone'] ?? null]),
        };
    }
}
