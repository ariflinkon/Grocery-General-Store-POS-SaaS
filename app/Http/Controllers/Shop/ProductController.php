<?php

namespace App\Http\Controllers\Shop;

use App\Domain\Catalog;
use App\Domain\DomainError;
use App\Domain\StockIn;
use App\Domain\StockLedger;
use App\Http\Controllers\Controller;
use App\Http\Present;
use App\Models\Batch;
use App\Models\Category;
use App\Models\Customer;
use App\Models\DueEntry;
use App\Models\Offer;
use App\Models\PointEntry;
use App\Models\Product;
use App\Models\ProductUnit;
use App\Support\Audit;
use App\Support\Tenant;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class ProductController extends Controller
{
    private const PRICE = 'nullable|integer|min:0|max:10000000000';

    /** What a device keeps to work without internet: products and customers changed since its last visit. No cost in it, for anybody. */
    public function catalog(Request $request)
    {
        $since = $request->validate(['since' => 'nullable|date'])['since'] ?? null;
        $now = now();
        $from = $since === null ? null : Carbon::parse($since)->utc()->subSeconds(5);
        $products = Product::query()->with(['units', 'barcodes', 'category'])->when($from, fn ($q) => $q->where('updated_at', '>=', $from))->get();
        $changed = $from === null ? null : DueEntry::query()->where('created_at', '>=', $from)->distinct()->pluck('customer_id');
        $customers = Customer::query()->when($from, fn ($q) => $q->where(fn ($w) => $w->where('updated_at', '>=', $from)->orWhereIn('id', $changed)))->get();
        $due = DueEntry::query()->whereIn('customer_id', $customers->pluck('id'))->groupBy('customer_id')->selectRaw('customer_id, sum(amount) as due')->pluck('due', 'customer_id');

        $points = PointEntry::query()->whereIn('customer_id', $customers->pluck('id'))->groupBy('customer_id')->selectRaw('customer_id, sum(points) as points')->pluck('points', 'customer_id');
        $here = StockLedger::branchStock();

        return ['at' => $now->toIso8601String(), 'products' => $products->map(fn (Product $p) => Present::product($p, $here)),
            // Always all of them: there are few, and an ended one must go. Offers that start later come along, so a device without internet has them on the day.
            'offers' => ! Tenant::shop()->plan?->has('offers') ? [] : Offer::query()->whereNull('ended_at')->where(fn ($q) => $q->whereNull('ends_on')->orWhere('ends_on', '>=', now('Asia/Dhaka')->toDateString()))->orderBy('id')->get()->map(fn (Offer $o) => Present::offer($o)),  'categories' => Category::query()->orderBy('sort')->orderBy('id')->pluck('name_bn'),
            'customers' => $customers->map(fn (Customer $c) => Present::customer($c, (int) ($due[$c->id] ?? 0), (int) ($points[$c->id] ?? 0)))];
    }

    public function store(Request $request, Catalog $catalog, StockIn $stock)
    {
        $data = $this->validated($request, null);
        $open = $request->validate(['opening.qty' => 'nullable|integer|min:1', 'opening.cost' => 'required_with:opening.qty|integer|min:0', 'opening.expiry' => 'nullable|date_format:Y-m-d', 'opening.batch_no' => 'nullable|string|max:60'])['opening'] ?? null;
        $product = DB::transaction(function () use ($catalog, $stock, $data, $open) {
            $product = $catalog->save(null, $data);
            isset($open['qty']) && $stock->opening($product, (int) $open['qty'], (int) $open['cost'], $open);

            return $product;
        });
        Audit::log('product.create', $product->name_bn);

        return ['product' => $this->fresh($product->id)];
    }

    public function update(Request $request, int $id, Catalog $catalog)
    {
        $product = Product::query()->findOrFail($id);
        $catalog->save($product, $this->validated($request, $product));
        $catalog->tellOwner();

        return ['product' => $this->fresh($id)];
    }

    /** Stock by batch, with cost. */
    public function batches(int $id)
    {
        $product = Product::query()->findOrFail($id);

        return ['batches' => Batch::query()->where('product_id', $product->id)->where('qty_on_hand', '!=', 0)->orderByRaw('case when expiry is null then 1 else 0 end')->orderBy('expiry')->orderBy('id')->get()->map(fn (Batch $b) => Present::batchWithCost($b))];
    }

    public function ready()
    {
        $have = Product::query()->pluck('name_bn');

        return ['items' => self::readyList(), 'have' => $have];
    }

    public function addReady(Request $request, Catalog $catalog)
    {
        $names = $request->validate(['names' => 'required|array|list|min:1|max:500', 'names.*' => 'string|max:160'])['names'];
        $rows = array_values(array_filter(self::readyList(), fn (array $r) => in_array($r['bn'], $names, true)));

        return ['added' => $catalog->addReady($rows)];
    }

    /** Many prices at once, from the daily price page. */
    public function prices(Request $request, Catalog $catalog)
    {
        $rows = $request->validate(['prices' => 'required|array|list|max:500', 'prices.*.unit_id' => 'required|integer', 'prices.*.retail' => 'required|integer|min:1|max:10000000000'])['prices'];
        DB::transaction(function () use ($rows, $catalog) {
            foreach ($rows as $row) {
                $catalog->setPrice(ProductUnit::query()->findOrFail($row['unit_id']), ['retail' => $row['retail']]);
            }
        });
        $catalog->tellOwner();

        return ['ok' => true];
    }

    /** @return list<array<string, mixed>> */
    public static function readyList(): array
    {
        return json_decode(file_get_contents(resource_path('shared/ready-products.json')), true);
    }

    private function fresh(int $id): array
    {
        return Present::product(Product::query()->with(['units', 'barcodes', 'category'])->findOrFail($id), StockLedger::branchStock());
    }

    private function validated(Request $request, ?Product $product): array
    {
        $own = fn (string $column) => Rule::unique('products', $column)->where('shop_id', Tenant::id())->ignore($product?->id);
        $data = $request->validate([
            'uuid' => 'nullable|uuid', 'name_bn' => 'required|string|max:160', 'name_en' => 'nullable|string|max:160', 'category' => 'nullable|string|max:80',
            'shortcode' => ['nullable', 'string', 'max:20', $own('shortcode')], 'plu' => ['nullable', 'integer', 'min:1', 'max:99999', $own('plu')],
            'vat_bp' => 'nullable|integer|between:0,10000', 'base' => [$product === null ? 'required' : 'prohibited', 'in:g,ml,pc'], 'low_stock' => 'nullable|integer|min:0', 'track_expiry' => 'boolean', 'on_price_list' => 'boolean', 'active' => 'boolean',
            'units' => 'required|array|list|min:1|max:8', 'units.*.id' => 'nullable|integer', 'units.*.name_bn' => 'required|string|max:40', 'units.*.name_en' => 'nullable|string|max:40',
            'units.*.factor' => 'required|integer|min:1|max:100000000', 'units.*.retail' => self::PRICE, 'units.*.wholesale' => self::PRICE, 'units.*.mrp' => self::PRICE, 'units.*.gov_price' => self::PRICE,
            'units.*.is_default' => 'boolean', 'units.*.barcodes' => 'array|max:10', 'units.*.barcodes.*' => 'string|max:40|regex:/^[\x21-\x7E]+$/',
        ], ['shortcode.unique' => 'এই শর্টকোড অন্য পণ্যে আছে।', 'plu.unique' => 'এই PLU নম্বর অন্য পণ্যে আছে।']);
        if (collect($data['units'])->where('is_default', true)->count() !== 1) {
            throw new DomainError('default_unit', 'একটি মাপ মূল হিসেবে বেছে নিন।', 'Choose exactly one main unit.');
        }
        $data['low_stock'] ??= 0;

        return $data;
    }
}
