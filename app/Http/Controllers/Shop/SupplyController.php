<?php

namespace App\Http\Controllers\Shop;

use App\Domain\DomainError;
use App\Domain\StockIn;
use App\Domain\Supply;
use App\Http\Controllers\Controller;
use App\Models\Product;
use App\Models\ProductUnit;
use App\Models\Purchase;
use App\Models\PurchaseOrder;
use App\Models\PurchasePhoto;
use App\Models\Supplier;
use App\Models\SupplierClaim;
use App\Models\SupplierEntry;
use App\Services\Uploads;
use App\Support\Tenant;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;

/** Purchases, suppliers, orders and goods that go back. All of it shows cost, so all of it needs `purchase`. */
class SupplyController extends Controller
{
    private const PAPERS = 6;

    public function __construct(private Supply $supply) {}

    // ------------------------------------------------------------------ purchases

    public function purchases(Request $request)
    {
        $supplier = $request->validate(['supplier' => 'nullable|integer'])['supplier'] ?? null;

        return ['purchases' => Purchase::query()->with(['supplier', 'photos', 'items.product', 'items.unit', 'items.batch'])->when($supplier, fn ($q) => $q->where('supplier_id', $supplier))->latest('id')->limit(100)->get()->map(fn (Purchase $p) => [
            'id' => $p->id, 'at' => $p->purchased_at->toIso8601String(), 'supplier' => $p->supplier?->name, 'invoice_no' => $p->invoice_no, 'total' => $p->total, 'paid' => $p->paid, 'photos' => $p->photos->pluck('id'),
            'items' => $p->items->map(fn ($i) => ['name_bn' => $i->product->name_bn, 'name_en' => $i->product->name_en, 'base' => $i->product->base, 'unit_bn' => $i->unit->name_bn, 'unit_en' => $i->unit->name_en, 'factor' => $i->unit->factor, 'qty' => $i->qty, 'free_qty' => $i->free_qty, 'cost' => $i->cost, 'expiry' => $i->batch->expiry?->format('Y-m-d')]),
        ])];
    }

    public function purchase(Request $request, StockIn $stock)
    {
        $data = $request->validate([
            'uuid' => 'required|uuid', 'order_id' => 'nullable|integer', 'supplier' => 'nullable|array', 'supplier.id' => 'nullable|integer', 'supplier.name' => 'required_without:supplier.id|string|max:120', 'supplier.phone' => 'nullable|string|max:20',
            'invoice_no' => 'nullable|string|max:60', 'paid' => 'required|integer|min:0', 'paid_from' => 'required|in:cash,bkash,nagad,rocket,card,bank',
            'items' => 'required|array|list|min:1|max:200', 'items.*.product_id' => 'required|integer', 'items.*.unit_id' => 'required|integer', 'items.*.qty' => 'required|integer|min:1|max:10000000000', 'items.*.free_qty' => 'nullable|integer|min:0|max:10000000000',
            'items.*.cost' => 'required|integer|min:0|max:100000000000', 'items.*.expiry' => 'nullable|date_format:Y-m-d', 'items.*.batch_no' => 'nullable|string|max:60', 'items.*.mrp' => 'nullable|integer|min:0', 'items.*.retail' => 'nullable|integer|min:1',
        ]);
        $order = isset($data['order_id']) ? PurchaseOrder::query()->findOrFail($data['order_id']) : null;
        $purchase = $stock->purchase($data);
        $order?->update(['status' => 'received', 'purchase_id' => $purchase->id]);

        return ['id' => $purchase->id];
    }

    /** A photo of the paper. It shows prices, so it lies outside the web folder and is read through the API only. */
    public function addPhoto(Request $request, int $id, Uploads $uploads)
    {
        $purchase = Purchase::query()->findOrFail($id);
        $request->validate(['file' => 'required|file|max:12288']);
        if ($purchase->photos()->count() >= self::PAPERS) {
            throw new DomainError('photos_full', 'এক চালানে সর্বোচ্চ ৬টি ছবি রাখা যায়।', 'At most 6 pictures for one purchase.');
        }
        PurchasePhoto::create(['purchase_id' => $purchase->id, 'path' => $uploads->paper($request->file('file'), 'papers/'.Tenant::shop()->uuid), 'user_id' => Tenant::user()->id]);

        return ['photos' => $purchase->photos()->pluck('id')];
    }

    public function photo(int $id, int $photo)
    {
        $row = PurchasePhoto::query()->where('purchase_id', $id)->findOrFail($photo);

        return response(Storage::disk('local')->get($row->path) ?? abort(404), 200, ['Content-Type' => 'image/jpeg', 'Cache-Control' => 'private, max-age=3600']);
    }

    // ------------------------------------------------------------------ suppliers

    public function suppliers()
    {
        $owed = SupplierEntry::query()->groupBy('supplier_id')->selectRaw('supplier_id, sum(amount) as owed')->pluck('owed', 'supplier_id');

        return ['suppliers' => Supplier::query()->orderBy('name')->get()->map(fn (Supplier $s) => $this->one($s, (int) ($owed[$s->id] ?? 0)))];
    }

    public function supplier(int $id)
    {
        $s = Supplier::query()->findOrFail($id);
        $balance = 0;
        $entries = SupplierEntry::query()->where('supplier_id', $id)->orderBy('occurred_at')->orderBy('id')->get();
        $invoices = Purchase::query()->where('supplier_id', $id)->pluck('invoice_no', 'id');

        return ['supplier' => $this->one($s, (int) $entries->sum('amount')), 'entries' => $entries->map(function (SupplierEntry $e) use (&$balance, $invoices) {
            $balance += $e->amount;

            return ['id' => $e->id, 'type' => $e->type, 'amount' => $e->amount, 'balance' => $balance, 'note' => $e->note ?? ($e->ref_type === 'purchase' ? $invoices[$e->ref_id] ?? null : null), 'at' => $e->occurred_at->toIso8601String()];
        })];
    }

    public function saveSupplier(Request $request)
    {
        $data = $request->validate(['id' => 'nullable|integer', 'name' => 'required|string|max:120', 'company' => 'nullable|string|max:120', 'phone' => 'nullable|string|max:20', 'sr_name' => 'nullable|string|max:120', 'sr_phone' => 'nullable|string|max:20', 'visit_days' => 'nullable|array|list', 'visit_days.*' => 'integer|between:0,6|distinct']);
        $data['visit_days'] = array_map('intval', $data['visit_days'] ?? []);
        if (Supplier::query()->where('name', $data['name'])->whereKeyNot($data['id'] ?? 0)->exists()) {
            throw new DomainError('supplier_exists', 'এই নামে আগেই একজন সাপ্লায়ার আছে।', 'There is a supplier with this name already.');
        }
        $s = isset($data['id']) ? tap(Supplier::query()->findOrFail($data['id']))->update($data) : Supplier::create($data)->refresh();

        return ['id' => $s->id];
    }

    public function pay(Request $request, int $id)
    {
        $this->supply->pay($id, $request->validate(['uuid' => 'required|uuid', 'amount' => 'required|integer|min:1', 'method' => 'required|in:cash,bkash,nagad,rocket,card,bank', 'note' => 'nullable|string|max:190']));

        return $this->supplier($id);
    }

    private function one(Supplier $s, int $owed): array
    {
        return $s->only(['id', 'name', 'company', 'phone', 'sr_name', 'sr_phone']) + ['visit_days' => $s->visit_days ?? [], 'owed' => $owed];
    }

    // ------------------------------------------------------------------ goods back

    public function claims()
    {
        return ['claims' => SupplierClaim::query()->with(['supplier', 'items.product', 'items.batch'])->orderByRaw('case when settled_at is null then 0 else 1 end')->latest('id')->limit(100)->get()->map(fn (SupplierClaim $c) => [
            'id' => $c->id, 'supplier' => $c->supplier->name, 'reason' => $c->reason, 'note' => $c->note, 'cost' => $c->cost, 'at' => $c->created_at->toIso8601String(), 'settled_by' => $c->settled_by, 'settled_amount' => $c->settled_amount, 'settled_at' => $c->settled_at?->toIso8601String(),
            'items' => $c->items->map(fn ($i) => ['id' => $i->id, 'name_bn' => $i->product->name_bn, 'name_en' => $i->product->name_en, 'base' => $i->product->base, 'qty' => $i->qty, 'cost' => $i->cost, 'expiry' => $i->batch->expiry?->format('Y-m-d')]),
        ])];
    }

    public function claim(Request $request)
    {
        $this->supply->claim($request->validate(['uuid' => 'required|uuid', 'supplier_id' => 'required|integer', 'reason' => 'required|in:expired,damaged,other', 'note' => 'nullable|string|max:190', 'items' => 'required|array|list|min:1|max:100', 'items.*.batch_id' => 'required|integer|distinct', 'items.*.qty' => 'required|integer|min:1']));

        return $this->claims();
    }

    public function settleClaim(Request $request, int $id)
    {
        $this->supply->settle(SupplierClaim::query()->findOrFail($id), $request->validate(['by' => 'required|in:credit,cash,goods,none', 'amount' => 'required_if:by,credit,cash|nullable|integer|min:0', 'expiry' => 'nullable|array', 'expiry.*' => 'nullable|date_format:Y-m-d']));

        return $this->claims();
    }

    // ------------------------------------------------------------------ orders

    public function orders()
    {
        return ['suggested' => $this->supply->suggest(), 'orders' => PurchaseOrder::query()->with('supplier')->orderByRaw("case when status = 'open' then 0 else 1 end")->latest('id')->limit(50)->get()->map(fn (PurchaseOrder $o) => ['id' => $o->id, 'supplier_id' => $o->supplier_id, 'supplier' => $o->supplier?->name, 'phone' => $o->supplier?->sr_phone ?: $o->supplier?->phone, 'status' => $o->status, 'items' => $o->items, 'note' => $o->note, 'at' => $o->created_at->toIso8601String()])];
    }

    public function saveOrder(Request $request)
    {
        $data = $request->validate(['uuid' => 'required|uuid', 'supplier_id' => 'nullable|integer', 'note' => 'nullable|string|max:190', 'items' => 'required|array|list|min:1|max:200', 'items.*.product_id' => 'required|integer', 'items.*.unit_id' => 'required|integer', 'items.*.qty' => 'required|integer|min:1']);
        isset($data['supplier_id']) && Supplier::query()->findOrFail($data['supplier_id']);
        foreach ($data['items'] as $i) {
            Product::query()->findOrFail($i['product_id']);
            ProductUnit::query()->where('product_id', $i['product_id'])->findOrFail($i['unit_id']);
        }
        $data['items'] = array_map(fn (array $i) => array_map('intval', $i), $data['items']);
        PurchaseOrder::query()->firstOrCreate(['uuid' => $data['uuid']], $data + ['user_id' => Tenant::user()->id]);

        return $this->orders();
    }

    public function cancelOrder(int $id)
    {
        PurchaseOrder::query()->where('status', 'open')->findOrFail($id)->update(['status' => 'cancelled']);

        return $this->orders();
    }
}
