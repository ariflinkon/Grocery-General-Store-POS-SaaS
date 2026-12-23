<?php

namespace App\Domain;

use App\Models\Batch;
use App\Models\CashEntry;
use App\Models\CashSession;
use App\Models\Category;
use App\Models\DueEntry;
use App\Models\Product;
use App\Models\Sale;
use App\Models\SaleItem;
use App\Models\SalePayment;
use App\Models\SaleReturn;
use App\Models\SaleReturnItem;
use App\Models\StockMovement;
use App\Models\SupplierClaim;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/** Every number an owner reads comes from the ledgers, grouped by the day in Dhaka. With $branch only that branch counts. */
class Reports
{
    /**
     * Profit is sales less returns and points used, real batch cost, losses and expenses, plus delivery charges.
     *
     * @param  'day'|'month'  $by
     * @return list<array<string, mixed>>
     */
    public function profit(Carbon $from, Carbon $to, string $by = 'day', ?int $branch = null): array
    {
        $range = $this->range($from, $to);
        $sum = function (Builder $q, string $at, string $what, string $as = 'n') use ($range, $by) {
            $key = $this->day($at, $by);

            return $q->whereBetween($at, $range)->groupBy(DB::raw($key))->selectRaw("$key as d, $what as $as");
        };
        $of = fn (Builder $q, string $column = 'branch_id') => $q->when($branch, fn ($w) => $w->where($column, $branch));
        $sales = $sum($of(Sale::query())->where('status', 'active'), 'sold_at', 'count(*) as bills, sum(total)', 'sold')->get()->keyBy('d');
        $returns = $sum($of(SaleReturn::query()), 'created_at', 'sum(amount)')->pluck('n', 'd');
        $points = $sum($of(SalePayment::query()->join('sales', 'sales.id', '=', 'sale_payments.sale_id')->where('sales.status', 'active')->where('method', 'points'), 'sales.branch_id'), 'sales.sold_at', 'sum(sale_payments.amount)')->pluck('n', 'd');
        $cost = $sum($of(StockMovement::query())->whereIn('type', StockLedger::SOLD), 'occurred_at', 'sum(cost)')->pluck('n', 'd');
        $lost = $sum($of(StockMovement::query())->whereIn('type', StockLedger::LOST), 'occurred_at', 'sum(cost)')->pluck('n', 'd');
        // Goods sent back to a supplier are a loss only as far as the supplier did not make them good.
        $claims = $branch !== null ? collect() : $sum(SupplierClaim::query(), 'settled_at', 'sum(cost - settled_amount)')->pluck('n', 'd');
        $spent = $sum($of(CashEntry::query())->whereIn('type', CashBook::SPENT), 'occurred_at', 'sum(amount)')->pluck('n', 'd');
        $earned = $sum($of(CashEntry::query())->whereIn('type', CashBook::EARNED), 'occurred_at', 'sum(amount)')->pluck('n', 'd');
        $given = $branch !== null ? collect() : $sum(DueEntry::query()->whereIn('type', ['sale', 'sale_void']), 'occurred_at', 'sum(amount)')->pluck('n', 'd');
        $received = $branch !== null ? collect() : $sum(DueEntry::query()->where('type', 'receive'), 'occurred_at', 'sum(amount)')->pluck('n', 'd');
        $rows = [];
        for ($d = $from->copy()->startOfDay(); $d <= $to; $by === 'day' ? $d->addDay() : $d->startOfMonth()->addMonth()) {
            $key = $by === 'day' ? $d->toDateString() : $d->format('Y-m');
            $n = fn ($set) => (int) ($set[$key] ?? 0);
            $sold = (int) ($sales[$key]->sold ?? 0);
            $row = ['date' => $key, 'bills' => (int) ($sales[$key]->bills ?? 0), 'sold' => $sold, 'returned' => $n($returns), 'points' => $n($points), 'net' => $sold - $n($returns) - $n($points),
                'cost' => -$n($cost), 'lost' => -$n($lost) + $n($claims), 'expense' => -$n($spent), 'other' => $n($earned)];
            $rows[] = $row + ['profit' => $row['net'] - $row['cost'] - $row['lost'] - $row['expense'] + $row['other'], 'due_given' => $n($given), 'due_received' => -$n($received)];
        }

        return $rows;
    }

    /** Every product: how much went, for how much, what it cost, what is left and how long since the last sale. */
    public function products(Carbon $from, Carbon $to, ?int $branch = null): array
    {
        $range = $this->range($from, $to);
        $sold = SaleItem::query()->join('sales', 'sales.id', '=', 'sale_items.sale_id')->where('sales.status', 'active')->whereBetween('sales.sold_at', $range)->when($branch, fn ($q) => $q->where('sales.branch_id', $branch))
            ->groupBy('product_id')->selectRaw('product_id, sum(qty) as qty, sum(net) as net')->get()->keyBy('product_id');
        $back = SaleReturnItem::query()->join('sale_items', 'sale_items.id', '=', 'sale_return_items.sale_item_id')->join('sale_returns', 'sale_returns.id', '=', 'sale_return_items.sale_return_id')->whereBetween('sale_returns.created_at', $range)
            ->when($branch, fn ($q) => $q->where('sale_returns.branch_id', $branch))->groupBy('sale_items.product_id')->selectRaw('sale_items.product_id, sum(sale_return_items.qty) as qty, sum(sale_return_items.amount) as net')->get()->keyBy('product_id');
        $moved = fn (array $types) => StockMovement::query()->whereIn('type', $types)->whereBetween('occurred_at', $range)->when($branch, fn ($q) => $q->where('branch_id', $branch))->groupBy('product_id')->selectRaw('product_id, sum(cost) as cost')->pluck('cost', 'product_id');
        [$cost, $lost] = [$moved(StockLedger::SOLD), $moved(StockLedger::LOST)];
        $stock = Batch::query()->when($branch, fn ($q) => $q->where('branch_id', $branch))->groupBy('product_id')->selectRaw('product_id, sum(qty_on_hand) as qty, sum(cost_on_hand) as cost, min(created_at) as since')->get()->keyBy('product_id');
        $last = SaleItem::query()->join('sales', 'sales.id', '=', 'sale_items.sale_id')->where('sales.status', 'active')->when($branch, fn ($q) => $q->where('sales.branch_id', $branch))->groupBy('product_id')->selectRaw('product_id, max(sales.sold_at) as at')->pluck('at', 'product_id');
        $categories = Category::query()->pluck('name_bn', 'id');
        $since = fn (?string $at) => $at === null ? null : (int) Carbon::parse($at, 'UTC')->diffInDays(now());

        return Product::query()->orderBy('id')->get()->map(function (Product $p) use ($sold, $back, $cost, $lost, $stock, $last, $categories, $since) {
            $net = (int) ($sold[$p->id]->net ?? 0) - (int) ($back[$p->id]->net ?? 0);
            $c = -(int) ($cost[$p->id] ?? 0);
            $l = -(int) ($lost[$p->id] ?? 0);

            return ['id' => $p->id, 'name_bn' => $p->name_bn, 'name_en' => $p->name_en, 'base' => $p->base, 'category' => $categories[$p->category_id] ?? null, 'qty' => (int) ($sold[$p->id]->qty ?? 0) - (int) ($back[$p->id]->qty ?? 0),
                'net' => $net, 'cost' => $c, 'lost' => $l, 'profit' => $net - $c - $l, 'stock' => (int) ($stock[$p->id]->qty ?? 0), 'stock_cost' => (int) ($stock[$p->id]->cost ?? 0),
                'idle' => $since($last[$p->id] ?? null), 'age' => $since($stock[$p->id]->since ?? null)];
        })->filter(fn ($r) => $r['qty'] !== 0 || $r['net'] !== 0 || $r['stock'] !== 0 || $r['lost'] !== 0)->values()->all();
    }

    /** Who sold how much, and how much discount they gave. */
    public function sellers(Carbon $from, Carbon $to, ?int $branch = null): array
    {
        $rows = Sale::query()->whereBetween('sold_at', $this->range($from, $to))->when($branch, fn ($q) => $q->where('branch_id', $branch))->groupBy('user_id')
            ->selectRaw("user_id, sum(case when status = 'active' then 1 else 0 end) as bills, sum(case when status = 'active' then total else 0 end) as sold, sum(case when status = 'void' then 1 else 0 end) as voids, sum(case when status = 'active' then discount else 0 end) as discount")->get();
        $off = SaleItem::query()->join('sales', 'sales.id', '=', 'sale_items.sale_id')->where('sales.status', 'active')->whereBetween('sales.sold_at', $this->range($from, $to))->when($branch, fn ($q) => $q->where('sales.branch_id', $branch))
            ->groupBy('sales.user_id')->selectRaw('sales.user_id, sum(sale_items.discount - sale_items.offer_off) as off')->pluck('off', 'user_id');
        $names = User::query()->whereIn('id', $rows->pluck('user_id'))->pluck('name', 'id');

        return $rows->map(fn ($r) => ['name' => $names[$r->user_id] ?? '', 'bills' => (int) $r->bills, 'sold' => (int) $r->sold, 'voids' => (int) $r->voids, 'discount' => (int) $r->discount + (int) ($off[$r->user_id] ?? 0)])->sortByDesc('sold')->values()->all();
    }

    /** Tax inside the sales, by rate, less what was given back. */
    public function vat(Carbon $from, Carbon $to): array
    {
        $range = $this->range($from, $to);
        $sold = SaleItem::query()->join('sales', 'sales.id', '=', 'sale_items.sale_id')->where('sales.status', 'active')->whereNotNull('sales.vat')->whereBetween('sales.sold_at', $range)->groupBy('vat_bp')->selectRaw('vat_bp, sum(net) as net, sum(sale_items.vat) as vat')->get();
        $back = SaleReturnItem::query()->join('sale_items', 'sale_items.id', '=', 'sale_return_items.sale_item_id')->join('sale_returns', 'sale_returns.id', '=', 'sale_return_items.sale_return_id')->whereNotNull('sale_items.vat_bp')->whereBetween('sale_returns.created_at', $range)
            ->groupBy('sale_items.vat_bp')->selectRaw('sale_items.vat_bp, sum(sale_return_items.amount) as net')->pluck('net', 'vat_bp');

        return $sold->pluck('vat_bp')->merge($back->keys())->unique()->sort()->map(function ($bp) use ($sold, $back) {
            $row = $sold->firstWhere('vat_bp', $bp);
            $returned = (int) ($back[$bp] ?? 0);

            return ['bp' => (int) $bp, 'net' => (int) ($row->net ?? 0) - $returned, 'vat' => (int) ($row->vat ?? 0) - Calc::mulDiv($returned, (int) $bp, 10000 + (int) $bp)];
        })->values()->all();
    }

    /** The day in five numbers, for the evening message. */
    public function summary(Carbon $day): array
    {
        $row = $this->profit($day, $day)[0];
        $closed = CashSession::query()->whereBetween('closed_at', $this->range($day, $day))->get();

        return $row + ['due_total' => (int) DueEntry::query()->sum('amount'), 'cash_gap' => $closed->isEmpty() ? null : (int) $closed->sum(fn (CashSession $s) => $s->counted - app(CashBook::class)->expected($s))];
    }

    /** @return array{0: Carbon, 1: Carbon} */
    private function range(Carbon $from, Carbon $to): array
    {
        return [$from->copy()->startOfDay()->utc(), $to->copy()->endOfDay()->utc()];
    }

    /** The date in Dhaka (always UTC+6) of a column kept in UTC, as SQL. */
    private function day(string $column, string $by): string
    {
        $length = $by === 'day' ? 10 : 7;

        return DB::getDriverName() === 'sqlite' ? "substr(datetime($column, '+6 hours'), 1, $length)" : "left(date_add($column, interval 6 hour), $length)";
    }
}
