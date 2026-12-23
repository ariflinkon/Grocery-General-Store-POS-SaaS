<?php

namespace App\Http\Controllers\Shop;

use App\Domain\DomainError;
use App\Domain\StockIn;
use App\Http\Controllers\Controller;
use App\Http\Present;
use App\Models\Batch;
use App\Models\Product;
use App\Models\Purchase;
use App\Models\StockDocument;
use App\Models\Supplier;
use App\Models\SupplierEntry;
use App\Support\Tenant;
use Illuminate\Http\Request;

class StockController extends Controller
{
    /** What needs a look: running low, expired, and expiring within 7, 15 and 30 days. */
    public function alerts()
    {
        $today = today('Asia/Dhaka');
        $expiring = Batch::query()->with('product')->where('qty_on_hand', '>', 0)->whereNotNull('expiry')->where('expiry', '<=', $today->copy()->addDays(30)->toDateString())->orderBy('expiry')->get();
        $low = Product::query()->where('active', true)->whereColumn('stock_qty', '<=', 'low_stock')->where(fn ($q) => $q->where('low_stock', '>', 0)->orWhere('stock_qty', '<', 0))->orderBy('stock_qty')->get();

        return [
            'low' => $low->map(fn (Product $p) => ['id' => $p->id, 'name_bn' => $p->name_bn, 'name_en' => $p->name_en, 'base' => $p->base, 'stock' => $p->stock_qty, 'low_stock' => $p->low_stock]),
            'expiring' => $expiring->map(fn (Batch $b) => ['product_id' => $b->product_id, 'name_bn' => $b->product->name_bn, 'name_en' => $b->product->name_en, 'base' => $b->product->base, 'days' => (int) $today->diffInDays($b->expiry->copy()->shiftTimezone('Asia/Dhaka'), false)] + Present::batchWithCost($b)),
        ];
    }

    public function purchases()
    {
        return ['purchases' => Purchase::query()->with(['supplier', 'items.product', 'items.unit', 'items.batch'])->latest('id')->limit(100)->get()->map(fn (Purchase $p) => [
            'id' => $p->id, 'at' => $p->purchased_at->toIso8601String(), 'supplier' => $p->supplier?->name, 'invoice_no' => $p->invoice_no, 'total' => $p->total, 'paid' => $p->paid,
            'items' => $p->items->map(fn ($i) => ['name_bn' => $i->product->name_bn, 'name_en' => $i->product->name_en, 'base' => $i->product->base, 'unit_bn' => $i->unit->name_bn, 'unit_en' => $i->unit->name_en, 'factor' => $i->unit->factor, 'qty' => $i->qty, 'free_qty' => $i->free_qty, 'cost' => $i->cost, 'expiry' => $i->batch->expiry?->format('Y-m-d')]),
        ])];
    }

    public function suppliers()
    {
        $owed = SupplierEntry::query()->groupBy('supplier_id')->selectRaw('supplier_id, sum(amount) as owed')->pluck('owed', 'supplier_id');

        return ['suppliers' => Supplier::query()->orderBy('name')->get()->map(fn (Supplier $s) => ['id' => $s->id, 'name' => $s->name, 'phone' => $s->phone, 'owed' => (int) ($owed[$s->id] ?? 0)])];
    }

    public function purchase(Request $request, StockIn $stock)
    {
        $data = $request->validate([
            'uuid' => 'required|uuid', 'supplier' => 'nullable|array', 'supplier.id' => 'nullable|integer', 'supplier.name' => 'required_without:supplier.id|string|max:120', 'supplier.phone' => 'nullable|string|max:20',
            'invoice_no' => 'nullable|string|max:60', 'paid' => 'required|integer|min:0', 'paid_from' => 'required|in:cash,bkash,nagad,rocket,card',
            'items' => 'required|array|list|min:1|max:200', 'items.*.product_id' => 'required|integer', 'items.*.unit_id' => 'required|integer', 'items.*.qty' => 'required|integer|min:1|max:10000000000', 'items.*.free_qty' => 'nullable|integer|min:0|max:10000000000',
            'items.*.cost' => 'required|integer|min:0|max:100000000000', 'items.*.expiry' => 'nullable|date_format:Y-m-d', 'items.*.batch_no' => 'nullable|string|max:60', 'items.*.mrp' => 'nullable|integer|min:0', 'items.*.retail' => 'nullable|integer|min:1',
        ]);

        return ['id' => $stock->purchase($data)->id];
    }

    public function repack(Request $request, StockIn $stock)
    {
        $this->needs('repacking');

        return $this->doc($stock->repack($request->validate(['uuid' => 'required|uuid', 'from_product_id' => 'required|integer', 'to_product_id' => 'required|integer|different:from_product_id', 'from_qty' => 'required|integer|min:1', 'to_qty' => 'required|integer|min:1', 'extra_cost' => 'nullable|integer|min:0', 'expiry' => 'nullable|date_format:Y-m-d', 'note' => 'nullable|string|max:190'])));
    }

    public function loss(Request $request, string $type, StockIn $stock)
    {
        return $this->doc($stock->loss($request->validate(['uuid' => 'required|uuid', 'product_id' => 'required|integer', 'qty' => 'required|integer|min:1', 'reason' => 'nullable|string|max:190']), $type));
    }

    public function audit(Request $request, StockIn $stock)
    {
        $this->needs('stock_audit');

        return $this->doc($stock->audit($request->validate(['uuid' => 'required|uuid', 'note' => 'nullable|string|max:190', 'items' => 'required|array|list|min:1|max:500', 'items.*.product_id' => 'required|integer|distinct', 'items.*.counted' => 'required|integer|min:0'])));
    }

    public function documents()
    {
        return ['documents' => StockDocument::query()->with('user')->latest('id')->limit(100)->get()->map(fn (StockDocument $d) => ['id' => $d->id, 'type' => $d->type, 'reason' => $d->reason, 'meta' => $d->meta, 'by' => $d->user->name, 'at' => $d->created_at->toIso8601String()])];
    }

    private function needs(string $feature): void
    {
        if (! Tenant::shop()->plan?->has($feature)) {
            throw new DomainError('not_in_plan', 'এই সুবিধা আপনার প্যাকেজে নেই।', 'Your package does not include this.', 403);
        }
    }

    private function doc(StockDocument $d): array
    {
        return ['document' => ['id' => $d->id, 'type' => $d->type, 'meta' => $d->meta]];
    }
}
