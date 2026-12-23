<?php

use App\Support\AppendOnlyTables;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** The due book in full, suppliers, deposits on empties, cheques and the accounts beside the drawer. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('shops', fn (Blueprint $t) => $t->date('locked_until')->nullable());   // nothing dated up to this day may change
        Schema::table('customers', function (Blueprint $t) {
            $t->string('link_token', 64)->nullable()->unique();
            $t->timestamp('reminded_at')->nullable();
        });
        Schema::table('suppliers', function (Blueprint $t) {
            $t->string('sr_name', 120)->nullable();
            $t->string('sr_phone', 20)->nullable();
            $t->json('visit_days')->nullable();               // 0 Sunday … 6 Saturday
        });
        Schema::table('supplier_entries', function (Blueprint $t) {
            $t->uuid()->nullable()->unique();
            $t->string('note', 190)->nullable();
        });
        Schema::table('cash_entries', fn (Blueprint $t) => $t->string('category', 40)->nullable());
        Schema::table('cash_sessions', fn (Blueprint $t) => $t->json('notes')->nullable());  // how many of each banknote

        Schema::create('standing_lists', function (Blueprint $t) {
            $t->id();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('customer_id')->constrained();
            $t->string('name', 80);
            $t->json('items');                                // [{product_id, unit_id, qty}]
            $t->timestamps();
        });
        Schema::create('halkhatas', function (Blueprint $t) {
            $t->id();
            $t->uuid();
            $t->foreignId('shop_id')->constrained();
            $t->string('title', 120);
            $t->date('held_on');
            $t->foreignId('user_id')->constrained();
            $t->timestamps();
            $t->unique(['shop_id', 'uuid']);
        });
        Schema::create('halkhata_guests', function (Blueprint $t) {
            $t->id();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('halkhata_id')->constrained();
            $t->foreignId('customer_id')->constrained();
            $t->bigInteger('due_then');
            $t->timestamp('invited_at')->nullable();
            $t->unique(['halkhata_id', 'customer_id']);
        });

        Schema::create('purchase_photos', function (Blueprint $t) {
            $t->id();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('purchase_id')->constrained();
            $t->string('path', 190);
            $t->foreignId('user_id')->constrained();
            $t->timestamps();
        });
        Schema::create('purchase_orders', function (Blueprint $t) {
            $t->id();
            $t->uuid();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('supplier_id')->nullable()->constrained();
            $t->string('status', 12)->default('open');        // open, received or cancelled
            $t->json('items');                                // [{product_id, unit_id, qty}]
            $t->string('note', 190)->nullable();
            $t->foreignId('purchase_id')->nullable()->constrained();
            $t->foreignId('user_id')->constrained();
            $t->timestamps();
            $t->unique(['shop_id', 'uuid']);
        });
        Schema::create('supplier_claims', function (Blueprint $t) {
            $t->id();
            $t->uuid();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('branch_id')->constrained();
            $t->foreignId('supplier_id')->constrained();
            $t->string('reason', 12);                         // expired, damaged or other
            $t->string('note', 190)->nullable();
            $t->unsignedBigInteger('cost');                   // what the goods had cost
            $t->string('settled_by', 12)->nullable();         // credit, cash, goods or none
            $t->unsignedBigInteger('settled_amount')->nullable();
            $t->timestamp('settled_at')->nullable();
            $t->foreignId('user_id')->constrained();
            $t->timestamps();
            $t->unique(['shop_id', 'uuid']);
        });
        Schema::create('supplier_claim_items', function (Blueprint $t) {
            $t->id();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('supplier_claim_id')->constrained();
            $t->foreignId('product_id')->constrained();
            $t->foreignId('batch_id')->constrained();
            $t->unsignedBigInteger('qty');
            $t->unsignedBigInteger('cost');
        });

        Schema::create('deposit_items', function (Blueprint $t) {
            $t->id();
            $t->foreignId('shop_id')->constrained();
            $t->string('name', 80);
            $t->unsignedBigInteger('value');                  // deposit for one
            $t->boolean('active')->default(true);
            $t->timestamps();
        });
        Schema::create('deposit_entries', function (Blueprint $t) {
            $t->id();
            $t->uuid();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('deposit_item_id')->constrained();
            $t->foreignId('customer_id')->nullable()->constrained();
            $t->foreignId('supplier_id')->nullable()->constrained();
            $t->integer('qty');                               // plus: a customer holds ours, or we hold the supplier's
            $t->bigInteger('amount');                         // plus: deposit money held for them
            $t->string('note', 190)->nullable();
            $t->foreignId('user_id')->constrained();
            $t->timestamp('occurred_at')->nullable();
            $t->timestamp('created_at')->nullable();
            $t->unique(['shop_id', 'uuid']);
        });

        Schema::create('cheques', function (Blueprint $t) {
            $t->id();
            $t->uuid();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('customer_id')->nullable()->constrained();   // from a customer, or
            $t->foreignId('supplier_id')->nullable()->constrained();   // to a supplier
            $t->string('bank', 80);
            $t->string('number', 40);
            $t->unsignedBigInteger('amount');
            $t->date('due_on');
            $t->string('status', 12)->default('waiting');     // waiting, cleared, bounced or cancelled
            $t->string('note', 190)->nullable();
            $t->foreignId('user_id')->constrained();
            $t->timestamp('settled_at')->nullable();
            $t->timestamps();
            $t->unique(['shop_id', 'uuid']);
            $t->index(['shop_id', 'status', 'due_on']);
        });

        AppendOnlyTables::guard(['deposit_entries']);
    }

    public function down(): void
    {
        Schema::disableForeignKeyConstraints();
        foreach (['cheques', 'deposit_entries', 'deposit_items', 'supplier_claim_items', 'supplier_claims', 'purchase_orders', 'purchase_photos', 'halkhata_guests', 'halkhatas', 'standing_lists'] as $table) {
            Schema::dropIfExists($table);
        }
        Schema::enableForeignKeyConstraints();
        Schema::table('shops', fn (Blueprint $t) => $t->dropColumn('locked_until'));
        Schema::table('customers', function (Blueprint $t) {
            $t->dropUnique(['link_token']);
            $t->dropColumn(['link_token', 'reminded_at']);
        });
        Schema::table('suppliers', fn (Blueprint $t) => $t->dropColumn(['sr_name', 'sr_phone', 'visit_days']));
        Schema::table('supplier_entries', function (Blueprint $t) {
            $t->dropUnique(['uuid']);
            $t->dropColumn(['uuid', 'note']);
        });
        Schema::table('cash_entries', fn (Blueprint $t) => $t->dropColumn('category'));
        Schema::table('cash_sessions', fn (Blueprint $t) => $t->dropColumn('notes'));
    }
};
