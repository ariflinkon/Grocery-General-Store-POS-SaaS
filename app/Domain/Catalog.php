<?php

namespace App\Domain;

use App\Models\Category;
use App\Models\PriceLog;
use App\Models\Product;
use App\Models\ProductBarcode;
use App\Models\ProductUnit;
use App\Models\SaleItem;
use App\Services\Notices;
use App\Support\Audit;
use App\Support\Show;
use App\Support\Tenant;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/** Products, their units and prices. */
class Catalog
{
    private const PRICES = ['retail', 'wholesale', 'mrp', 'gov_price'];

    /** @var list<array{0: string, 1: int, 2: ?int}> product, price before, price now */
    private array $changed = [];

    public function __construct(private Notices $notices) {}

    /** One word to the owner for all prices changed in this request. */
    public function tellOwner(): void
    {
        [$rows, $this->changed] = [$this->changed, []];
        $rows !== [] && $this->notices->byStaff('price', Show::pair(fn (Show $s) => $s->digits(count($rows)).$s->t('টি দাম বদলেছে', ' prices changed')),
            Show::pair(fn (Show $s) => collect($rows)->take(5)->map(fn ($r) => $r[0].' '.$s->taka($r[1]).$s->t(' থেকে ', ' to ').$s->taka((int) $r[2]))->implode(', ').'. '.Tenant::user()->name), 'goods/prices');
    }

    public function save(?Product $product, array $data): Product
    {
        return DB::transaction(function () use ($product, $data) {
            $fields = collect($data)->only(['name_bn', 'name_en', 'shortcode', 'plu', 'vat_bp', 'low_stock', 'track_expiry', 'on_price_list', 'active'])->all();
            $fields['category_id'] = blank($data['category'] ?? null) ? null : Category::query()->firstOrCreate(['name_bn' => $data['category']])->id;
            if ($product === null) {
                $this->checkLimit(1);
                $product = Product::create($fields + ['uuid' => $data['uuid'] ?? (string) Str::uuid(), 'base' => $data['base']])->refresh();
            } else {
                $product->update($fields);
                $product->touch();
            }
            $this->saveUnits($product, $data['units']);

            return $product->load('units', 'barcodes', 'category');
        });
    }

    public function setPrice(ProductUnit $unit, array $prices): void
    {
        $unit->fill($prices);
        if (! $unit->isDirty()) {
            return;
        }
        $before = array_intersect_key($unit->getOriginal(), array_flip(self::PRICES));
        $logged = $unit->isDirty(['retail', 'wholesale']);
        $unit->save();
        if ($logged) {
            PriceLog::create(['product_unit_id' => $unit->id, 'retail' => $unit->retail, 'wholesale' => $unit->wholesale, 'user_id' => Tenant::user()->id]);
            ($before['retail'] ?? null) !== null && $unit->retail !== $before['retail'] && $this->changed[] = [$unit->product->name_bn, $before['retail'], $unit->retail];
            Audit::log('price.change', $unit->product->name_bn, ['unit' => $unit->name_bn, 'from' => $before['retail'] ?? null, 'to' => $unit->retail]);
        }
        $unit->product->touch();   // devices fetch what changed since their last visit
    }

    /**
     * Adds products from the ready list. Prices stay empty: the shop knows its own.
     *
     * @param  list<array<string, mixed>>  $rows
     */
    public function addReady(array $rows): int
    {
        return DB::transaction(function () use ($rows) {
            $have = Product::query()->pluck('name_bn')->flip();
            $rows = array_filter($rows, fn ($r) => ! $have->has($r['bn']));
            $this->checkLimit(count($rows));
            foreach ($rows as $r) {
                $this->save(null, [
                    'name_bn' => $r['bn'], 'name_en' => $r['en'], 'category' => $r['cat'], 'base' => $r['base'], 'track_expiry' => $r['expiry'] ?? false, 'on_price_list' => $r['list'] ?? false,
                    'units' => array_map(fn ($u, $i) => ['name_bn' => $u[0], 'name_en' => $u[1], 'factor' => $u[2], 'is_default' => $i === 0, 'barcodes' => []], $r['units'], array_keys($r['units'])),
                ]);
            }

            return count($rows);
        });
    }

    private function checkLimit(int $more): void
    {
        $limit = Tenant::shop()->plan?->limit('products');
        if ($limit !== null && Product::query()->where('active', true)->count() + $more > $limit) {
            throw new DomainError('limit_products', "আপনার প্যাকেজে সর্বোচ্চ {$limit}টি পণ্য রাখা যায়।", "Your package allows up to $limit products.", 403);
        }
    }

    private function saveUnits(Product $product, array $units): void
    {
        $kept = [];
        foreach ($units as $sort => $u) {
            $unit = isset($u['id']) ? ProductUnit::query()->where('product_id', $product->id)->findOrFail($u['id']) : new ProductUnit(['product_id' => $product->id]);
            if ($unit->exists && $unit->factor !== (int) $u['factor'] && SaleItem::query()->where('product_unit_id', $unit->id)->exists()) {
                throw new DomainError('unit_in_use', "“{$unit->name_bn}” দিয়ে বিক্রি হয়েছে, তাই এর মাপ বদলানো যাবে না। নতুন মাপ যোগ করুন।", 'This unit was sold already, so its size cannot change. Add a new unit.');
            }
            $unit->fill(['name_bn' => $u['name_bn'], 'name_en' => $u['name_en'] ?? $u['name_bn'], 'factor' => $u['factor'], 'is_default' => $u['is_default'] ?? false, 'sort' => $sort, 'active' => true]);
            $unit->exists || $unit->save();
            $this->setPrice($unit, array_intersect_key($u, array_flip(self::PRICES)));
            $unit->isDirty() && $unit->save();
            $kept[] = $unit->id;
            $this->saveBarcodes($product, $unit, $u['barcodes'] ?? []);
        }
        // A unit that was sold stays for old bills, but is not offered any more.
        ProductUnit::query()->where('product_id', $product->id)->whereNotIn('id', $kept)->get()->each(function (ProductUnit $unit) {
            ProductBarcode::query()->where('product_unit_id', $unit->id)->delete();
            $unit->update(['active' => false, 'is_default' => false]);
        });
    }

    private function saveBarcodes(Product $product, ProductUnit $unit, array $codes): void
    {
        $codes = array_values(array_unique(array_filter(array_map('trim', $codes))));
        $other = ProductBarcode::query()->whereIn('code', $codes)->where('product_id', '!=', $product->id)->first();
        if ($other !== null) {
            $name = Product::query()->find($other->product_id)?->name_bn;
            throw new DomainError('barcode_taken', "বারকোড {$other->code} আগেই “{$name}”-এ আছে।", "Barcode {$other->code} already belongs to “{$name}”.");
        }
        ProductBarcode::query()->where('product_id', $product->id)->where(fn ($q) => $q->whereIn('code', $codes)->orWhere('product_unit_id', $unit->id))->delete();
        foreach ($codes as $code) {
            ProductBarcode::create(['product_id' => $product->id, 'product_unit_id' => $unit->id, 'code' => $code]);
        }
    }
}
