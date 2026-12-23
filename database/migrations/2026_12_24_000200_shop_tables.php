<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * A shop's own data. Money is in paisa, weight in grams, volume in millilitres: whole numbers everywhere.
 * stock_movements, due_entries, supplier_entries and cash_entries are append-only ledgers.
 */
return new class extends Migration
{
    private const LEDGERS = ['stock_movements', 'due_entries', 'supplier_entries', 'cash_entries', 'price_logs', 'audit_logs'];

    public function up(): void
    {
        Schema::create('categories', function (Blueprint $t) {
            $t->id();
            $t->foreignId('shop_id')->constrained();
            $t->string('name_bn', 80);
            $t->string('name_en', 80)->nullable();
            $t->unsignedInteger('sort')->default(0);
            $t->timestamps();
            $t->unique(['shop_id', 'name_bn']);
        });
        Schema::create('products', function (Blueprint $t) {
            $t->id();
            $t->uuid();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('category_id')->nullable()->constrained();
            $t->string('name_bn', 160);
            $t->string('name_en', 160)->nullable();
            $t->string('shortcode', 20)->nullable();
            $t->unsignedInteger('plu')->nullable();          // the number a label scale prints into its barcode
            $t->string('base', 2);                            // g, ml or pc
            $t->bigInteger('low_stock')->default(0);          // in base units
            $t->boolean('track_expiry')->default(false);
            $t->boolean('on_price_list')->default(false);
            $t->boolean('active')->default(true);
            $t->bigInteger('stock_qty')->default(0);          // kept from the ledger, see ledger:verify
            $t->timestamps();
            $t->unique(['shop_id', 'uuid']);
            $t->unique(['shop_id', 'shortcode']);
            $t->unique(['shop_id', 'plu']);
            $t->index(['shop_id', 'updated_at']);
        });
        Schema::create('product_units', function (Blueprint $t) {
            $t->id();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('product_id')->constrained();
            $t->string('name_bn', 40);
            $t->string('name_en', 40);
            $t->unsignedBigInteger('factor');                 // base units in one of these: a 50 kg sack is 50000
            $t->unsignedBigInteger('retail')->nullable();
            $t->unsignedBigInteger('wholesale')->nullable();
            $t->unsignedBigInteger('mrp')->nullable();
            $t->unsignedBigInteger('gov_price')->nullable();
            $t->boolean('is_default')->default(false);
            $t->boolean('active')->default(true);
            $t->unsignedInteger('sort')->default(0);
            $t->timestamps();
        });
        Schema::create('product_barcodes', function (Blueprint $t) {
            $t->id();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('product_id')->constrained();
            $t->foreignId('product_unit_id')->constrained();
            $t->string('code', 40);
            $t->unique(['shop_id', 'code']);
        });
        Schema::create('price_logs', function (Blueprint $t) {
            $t->id();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('product_unit_id')->constrained();
            $t->unsignedBigInteger('retail')->nullable();
            $t->unsignedBigInteger('wholesale')->nullable();
            $t->foreignId('user_id')->nullable();
            $t->timestamp('created_at')->nullable();
        });

        Schema::create('suppliers', function (Blueprint $t) {
            $t->id();
            $t->foreignId('shop_id')->constrained();
            $t->string('name', 120);
            $t->string('company', 120)->nullable();
            $t->string('phone', 20)->nullable();
            $t->timestamps();
        });
        Schema::create('purchases', function (Blueprint $t) {
            $t->id();
            $t->uuid();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('branch_id')->constrained();
            $t->foreignId('supplier_id')->nullable()->constrained();
            $t->string('invoice_no', 60)->nullable();
            $t->unsignedBigInteger('total');
            $t->unsignedBigInteger('paid')->default(0);
            $t->string('paid_from', 20)->nullable();
            $t->foreignId('user_id')->constrained();
            $t->timestamp('purchased_at')->nullable();
            $t->timestamps();
            $t->unique(['shop_id', 'uuid']);
        });
        Schema::create('batches', function (Blueprint $t) {
            $t->id();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('branch_id')->constrained();
            $t->foreignId('product_id')->constrained();
            $t->string('batch_no', 60)->nullable();
            $t->date('expiry')->nullable();
            $t->unsignedBigInteger('mrp')->nullable();
            $t->boolean('is_shortfall')->default(false);      // sold before it was entered; settled by the next stock-in
            $t->bigInteger('qty_in')->default(0);
            $t->bigInteger('cost_in')->default(0);
            $t->bigInteger('qty_on_hand')->default(0);        // both kept from the ledger
            $t->bigInteger('cost_on_hand')->default(0);
            $t->timestamps();
            $t->index(['shop_id', 'product_id', 'qty_on_hand']);
            $t->index(['shop_id', 'expiry']);
        });
        Schema::create('purchase_items', function (Blueprint $t) {
            $t->id();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('purchase_id')->constrained();
            $t->foreignId('product_id')->constrained();
            $t->foreignId('product_unit_id')->constrained();
            $t->foreignId('batch_id')->constrained();
            $t->unsignedBigInteger('qty');
            $t->unsignedBigInteger('free_qty')->default(0);
            $t->unsignedBigInteger('cost');
        });
        Schema::create('supplier_entries', function (Blueprint $t) {
            $t->id();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('supplier_id')->constrained();
            $t->string('type', 30);
            $t->bigInteger('amount');                         // plus: we owe more
            $t->string('ref_type', 30)->nullable();
            $t->unsignedBigInteger('ref_id')->nullable();
            $t->foreignId('user_id')->nullable();
            $t->timestamp('occurred_at')->nullable();
            $t->timestamp('created_at')->nullable();
        });

        Schema::create('stock_documents', function (Blueprint $t) {
            $t->id();
            $t->uuid();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('branch_id')->constrained();
            $t->string('type', 20);                           // opening, repack, damage, shrink, audit
            $t->string('reason', 190)->nullable();
            $t->json('meta')->nullable();
            $t->foreignId('user_id')->constrained();
            $t->timestamps();
            $t->unique(['shop_id', 'uuid']);
        });
        Schema::create('stock_movements', function (Blueprint $t) {
            $t->id();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('branch_id')->constrained();
            $t->foreignId('product_id')->constrained();
            $t->foreignId('batch_id')->constrained();
            $t->string('type', 20);
            $t->bigInteger('qty');
            $t->bigInteger('cost');                           // same sign as qty
            $t->string('ref_type', 30)->nullable();
            $t->unsignedBigInteger('ref_id')->nullable();
            $t->unsignedBigInteger('line_id')->nullable();
            $t->foreignId('user_id')->nullable();
            $t->timestamp('occurred_at')->nullable();
            $t->timestamp('created_at')->nullable();
            $t->index(['shop_id', 'product_id', 'id']);
            $t->index(['shop_id', 'type', 'occurred_at']);
            $t->index(['ref_type', 'ref_id']);
        });

        Schema::create('customers', function (Blueprint $t) {
            $t->id();
            $t->uuid();
            $t->foreignId('shop_id')->constrained();
            $t->string('name', 120);
            $t->string('phone', 20)->nullable();
            $t->string('address', 190)->nullable();
            $t->string('tier', 12)->default('retail');
            $t->unsignedBigInteger('credit_limit')->nullable();
            $t->date('due_date')->nullable();
            $t->timestamps();
            $t->unique(['shop_id', 'uuid']);
            $t->index(['shop_id', 'phone']);
        });
        Schema::create('due_entries', function (Blueprint $t) {
            $t->id();
            $t->uuid()->nullable();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('customer_id')->constrained();
            $t->string('type', 30);                           // opening, sale, sale_void, return, receive
            $t->bigInteger('amount');                         // plus: the customer owes more
            $t->string('ref_type', 30)->nullable();
            $t->unsignedBigInteger('ref_id')->nullable();
            $t->string('note', 190)->nullable();
            $t->foreignId('user_id')->nullable();
            $t->timestamp('occurred_at')->nullable();
            $t->timestamp('created_at')->nullable();
            $t->unique(['shop_id', 'uuid']);
            $t->index(['shop_id', 'customer_id']);
        });

        Schema::create('sales', function (Blueprint $t) {
            $t->id();
            $t->uuid();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('branch_id')->constrained();
            $t->foreignId('device_id')->constrained();
            $t->string('memo_no', 24);
            $t->foreignId('user_id')->constrained();
            $t->foreignId('approved_by')->nullable();
            $t->foreignId('customer_id')->nullable()->constrained();
            $t->string('tier', 12)->default('retail');
            $t->unsignedBigInteger('subtotal');               // after line discounts
            $t->unsignedBigInteger('discount')->default(0);
            $t->bigInteger('rounding')->default(0);
            $t->unsignedBigInteger('total');
            $t->string('status', 12)->default('active');      // active or void; the row is never deleted
            $t->string('void_reason', 190)->nullable();
            $t->foreignId('voided_by')->nullable();
            $t->timestamp('voided_at')->nullable();
            $t->string('public_token', 64)->unique();
            $t->boolean('link_revoked')->default(false);
            $t->json('flags')->nullable();                    // over_mrp, shortfall…
            $t->timestamp('sold_at')->nullable();
            $t->timestamps();
            $t->unique(['shop_id', 'uuid']);
            $t->unique(['shop_id', 'memo_no']);
            $t->index(['shop_id', 'sold_at']);
        });
        Schema::create('sale_items', function (Blueprint $t) {
            $t->id();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('sale_id')->constrained();
            $t->foreignId('product_id')->constrained();
            $t->foreignId('product_unit_id')->constrained();
            $t->string('name_bn', 160);
            $t->string('name_en', 160)->nullable();
            $t->string('unit_bn', 40);
            $t->string('unit_en', 40);
            $t->string('base', 2);
            $t->unsignedBigInteger('factor');
            $t->unsignedBigInteger('qty');
            $t->unsignedBigInteger('unit_price');
            $t->boolean('by_amount')->default(false);
            $t->unsignedBigInteger('discount')->default(0);
            $t->unsignedBigInteger('total');
            $t->unsignedBigInteger('net');                    // total less its share of the bill discount and rounding
        });
        Schema::create('sale_payments', function (Blueprint $t) {
            $t->id();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('sale_id')->constrained();
            $t->string('method', 12);
            $t->unsignedBigInteger('amount');
            $t->unsignedBigInteger('tendered')->nullable();
            $t->string('ref', 60)->nullable();
        });
        Schema::create('sale_returns', function (Blueprint $t) {
            $t->id();
            $t->uuid();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('branch_id')->constrained();
            $t->foreignId('sale_id')->constrained();
            $t->foreignId('user_id')->constrained();
            $t->unsignedBigInteger('amount');
            $t->string('method', 12);                         // cash, a mobile account, due or exchange
            $t->foreignId('used_in_sale_id')->nullable();
            $t->string('reason', 190)->nullable();
            $t->timestamps();
            $t->unique(['shop_id', 'uuid']);
        });
        Schema::create('sale_return_items', function (Blueprint $t) {
            $t->id();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('sale_return_id')->constrained();
            $t->foreignId('sale_item_id')->constrained();
            $t->unsignedBigInteger('qty');
            $t->unsignedBigInteger('amount');
            $t->boolean('damaged')->default(false);
        });

        Schema::create('cash_sessions', function (Blueprint $t) {
            $t->id();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('branch_id')->constrained();
            $t->foreignId('opened_by')->constrained('users');
            $t->unsignedBigInteger('opening');
            $t->timestamp('opened_at')->nullable();
            $t->foreignId('closed_by')->nullable();
            $t->bigInteger('counted')->nullable();
            $t->bigInteger('expected')->nullable();           // as it stood when closed
            $t->string('note', 190)->nullable();
            $t->timestamp('closed_at')->nullable();
            $t->timestamps();
            $t->index(['shop_id', 'branch_id', 'closed_at']);
        });
        Schema::create('cash_entries', function (Blueprint $t) {
            $t->id();
            $t->uuid()->nullable();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('branch_id')->constrained();
            $t->foreignId('cash_session_id')->nullable()->constrained();
            $t->string('account', 12);                        // cash, bkash, nagad, rocket, card
            $t->string('type', 30);
            $t->bigInteger('amount');
            $t->string('ref_type', 30)->nullable();
            $t->unsignedBigInteger('ref_id')->nullable();
            $t->string('note', 190)->nullable();
            $t->foreignId('user_id')->nullable();
            $t->timestamp('occurred_at')->nullable();
            $t->timestamp('created_at')->nullable();
            $t->unique(['shop_id', 'uuid']);
            $t->index(['shop_id', 'account', 'occurred_at']);
        });

        $this->guardLedgers();
    }

    /** The database itself refuses to change or delete a ledger row. Hosts that forbid triggers still have the check in LedgerModel. */
    private function guardLedgers(): void
    {
        $driver = DB::getDriverName();
        foreach (self::LEDGERS as $table) {
            foreach (['UPDATE', 'DELETE'] as $event) {
                $name = "{$table}_no_".strtolower($event);
                $sql = match ($driver) {
                    'sqlite' => "CREATE TRIGGER $name BEFORE $event ON $table BEGIN SELECT RAISE(ABORT, '$table is append-only'); END",
                    'mysql', 'mariadb' => "CREATE TRIGGER $name BEFORE $event ON $table FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '$table is append-only'",
                    default => null,
                };
                try {
                    $sql && DB::unprepared($sql);
                } catch (Throwable $e) {
                    logger()->warning("No trigger on $table: ".$e->getMessage());
                }
            }
        }
    }

    public function down(): void
    {
        Schema::disableForeignKeyConstraints();
        foreach (['cash_entries', 'cash_sessions', 'sale_return_items', 'sale_returns', 'sale_payments', 'sale_items', 'sales', 'due_entries', 'customers', 'stock_movements', 'stock_documents', 'supplier_entries', 'purchase_items', 'batches', 'purchases', 'suppliers', 'price_logs', 'product_barcodes', 'product_units', 'products', 'categories'] as $table) {
            Schema::dropIfExists($table);
        }
        Schema::enableForeignKeyConstraints();
    }
};
