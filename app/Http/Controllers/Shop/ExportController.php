<?php

namespace App\Http\Controllers\Shop;

use App\Http\Controllers\Controller;
use App\Support\Audit;
use App\Support\Tenant;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/** Everything a shop has written, for the owner to keep. Page by page, so that a big shop does not choke a small server. */
class ExportController extends Controller
{
    private const PAGE = 2000;

    public function __invoke(Request $request, string $kind)
    {
        $page = (int) ($request->validate(['page' => 'nullable|integer|min:1'])['page'] ?? 1);
        $rows = $this->query($kind)->offset(($page - 1) * self::PAGE)->limit(self::PAGE + 1)->get();
        $page === 1 && Audit::log('export', $kind);

        return ['rows' => $rows->take(self::PAGE), 'more' => $rows->count() > self::PAGE];
    }

    private function query(string $kind): Builder
    {
        $of = fn (string $table) => DB::table($table)->where("$table.shop_id", Tenant::id())->orderBy("$table.id");
        $names = fn (Builder $q, string $table) => $q->leftJoin('customers', 'customers.id', '=', "$table.customer_id");

        return match ($kind) {
            'products' => $of('products')->join('product_units', 'product_units.product_id', '=', 'products.id')->orderBy('product_units.id')->select('products.id', 'products.name_bn', 'products.name_en', 'products.base', 'product_units.name_bn as unit', 'product_units.factor', 'product_units.retail', 'product_units.wholesale', 'products.stock_qty'),
            'customers' => $of('customers')->select('customers.id', 'customers.name', 'customers.phone', 'customers.address')->selectSub(DB::table('due_entries')->whereColumn('due_entries.customer_id', 'customers.id')->selectRaw('coalesce(sum(amount), 0)'), 'due'),
            'sales' => $names($of('sales'), 'sales')->select('sales.id', 'sales.memo_no', 'sales.sold_at', 'customers.name as customer', 'sales.subtotal', 'sales.discount', 'sales.rounding', 'sales.total', 'sales.vat', 'sales.status'),
            'sale_items' => $of('sale_items')->join('sales', 'sales.id', '=', 'sale_items.sale_id')->select('sales.memo_no', 'sale_items.name_bn', 'sale_items.base', 'sale_items.qty', 'sale_items.unit_bn as unit', 'sale_items.unit_price', 'sale_items.discount', 'sale_items.total'),
            'payments' => $of('sale_payments')->join('sales', 'sales.id', '=', 'sale_payments.sale_id')->select('sales.memo_no', 'sale_payments.method', 'sale_payments.amount'),
            'dues' => $names($of('due_entries'), 'due_entries')->select('due_entries.occurred_at', 'customers.name as customer', 'due_entries.type', 'due_entries.amount', 'due_entries.note'),
            'suppliers' => $of('supplier_entries')->join('suppliers', 'suppliers.id', '=', 'supplier_entries.supplier_id')->select('supplier_entries.occurred_at', 'suppliers.name as supplier', 'supplier_entries.type', 'supplier_entries.amount', 'supplier_entries.note'),
            'cash' => $of('cash_entries')->select('occurred_at', 'account', 'type', 'amount', 'note'),
            'stock' => $of('stock_movements')->join('products', 'products.id', '=', 'stock_movements.product_id')->select('stock_movements.occurred_at', 'products.name_bn', 'products.base', 'stock_movements.type', 'stock_movements.qty', 'stock_movements.cost'),
        };
    }

    public const KINDS = ['products', 'customers', 'sales', 'sale_items', 'payments', 'dues', 'suppliers', 'cash', 'stock'];
}
