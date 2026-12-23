<?php

use App\Support\AppendOnlyTables;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/** VAT, offers, points and members, home delivery, branches, attendance and pay, and what the owner is told. */
return new class extends Migration
{
    private const LEDGERS = ['point_entries', 'pay_entries'];

    public function up(): void
    {
        Schema::table('products', fn (Blueprint $t) => $t->unsignedInteger('vat_bp')->nullable());    // null: the rate of the shop
        Schema::table('sales', function (Blueprint $t) {
            $t->unsignedBigInteger('vat')->nullable();        // inside the total; null when the shop had no VAT
            $t->string('buyer_bin', 30)->nullable();
        });
        Schema::table('sale_items', function (Blueprint $t) {
            $t->unsignedInteger('vat_bp')->nullable();
            $t->unsignedBigInteger('vat')->default(0);
            $t->unsignedBigInteger('offer_off')->default(0);  // the part of `discount` that an offer gave
            $t->foreignId('offer_id')->nullable();
        });
        Schema::table('customers', function (Blueprint $t) {
            $t->string('member_no', 20)->nullable();
            $t->date('member_until')->nullable();
            $t->boolean('no_messages')->default(false);       // asked not to get automatic messages
            $t->unique(['shop_id', 'member_no']);
        });
        Schema::table('branches', fn (Blueprint $t) => $t->string('address', 255)->nullable());
        Schema::table('users', fn (Blueprint $t) => $t->unsignedBigInteger('notices_seen')->default(0));

        // An offer is never changed, only ended: a bill made offline is checked against the offer it was made with.
        Schema::create('offers', function (Blueprint $t) {
            $t->id();
            $t->foreignId('shop_id')->constrained();
            $t->string('name', 120);
            $t->string('kind', 12);                           // percent, less, bundle, free
            $t->json('rule');
            $t->boolean('members_only')->default(false);
            $t->date('starts_on');
            $t->date('ends_on')->nullable();
            $t->timestamp('ended_at')->nullable();
            $t->foreignId('user_id')->constrained();
            $t->timestamps();
            $t->index(['shop_id', 'ends_on']);
        });
        Schema::create('point_entries', function (Blueprint $t) {
            $t->id();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('customer_id')->constrained();
            $t->string('type', 20);                           // earn, use, void, return, adjust
            $t->bigInteger('points');
            $t->string('ref_type', 30)->nullable();
            $t->unsignedBigInteger('ref_id')->nullable();
            $t->string('note', 190)->nullable();
            $t->foreignId('user_id')->nullable();
            $t->timestamp('created_at')->nullable();
            $t->index(['shop_id', 'customer_id']);
        });
        Schema::create('deliveries', function (Blueprint $t) {
            $t->id();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('sale_id')->unique()->constrained();
            $t->string('name', 120);
            $t->string('phone', 20)->nullable();
            $t->string('address', 255);
            $t->unsignedBigInteger('charge')->default(0);
            $t->unsignedBigInteger('cod')->default(0);        // of the bill, without the charge
            $t->string('rider', 120)->nullable();
            $t->string('status', 12)->default('waiting');     // waiting, out, done, back
            $t->string('paid_to', 12)->nullable();            // the account the money went into
            $t->timestamp('done_at')->nullable();
            $t->string('note', 190)->nullable();
            $t->timestamps();
            $t->index(['shop_id', 'status']);
        });

        Schema::create('workers', function (Blueprint $t) {
            $t->id();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('user_id')->nullable()->constrained();   // when this worker also signs in
            $t->string('name', 120);
            $t->string('phone', 20)->nullable();
            $t->unsignedBigInteger('salary')->default(0);          // a month
            $t->date('joined_on')->nullable();
            $t->boolean('active')->default(true);
            $t->timestamps();
        });
        Schema::create('attendances', function (Blueprint $t) {
            $t->id();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('worker_id')->constrained();
            $t->date('day');
            $t->string('status', 10);                              // here, half, leave, absent
            $t->timestamp('in_at')->nullable();
            $t->timestamp('out_at')->nullable();
            $t->foreignId('user_id')->constrained();
            $t->timestamps();
            $t->unique(['worker_id', 'day']);
        });
        Schema::create('pay_entries', function (Blueprint $t) {
            $t->id();
            $t->uuid();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('worker_id')->constrained();
            $t->string('type', 12);                                // earned, paid
            $t->string('month', 7)->nullable();
            $t->bigInteger('amount');                              // plus: the shop owes the worker
            $t->string('note', 190)->nullable();
            $t->foreignId('user_id')->constrained();
            $t->timestamp('created_at')->nullable();
            $t->unique(['shop_id', 'uuid']);
        });

        Schema::create('notices', function (Blueprint $t) {
            $t->id();
            $t->foreignId('shop_id')->constrained();
            $t->string('kind', 20);
            $t->string('once', 60)->nullable();                    // the same thing is told once
            $t->string('title_bn', 160);
            $t->string('title_en', 160);
            $t->text('body_bn');
            $t->text('body_en');
            $t->string('link', 120)->nullable();
            $t->timestamp('created_at')->nullable();
            $t->unique(['shop_id', 'once']);
            $t->index(['shop_id', 'id']);
        });
        Schema::create('push_targets', function (Blueprint $t) {
            $t->id();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('user_id')->constrained()->cascadeOnDelete();
            $t->foreignId('device_id')->constrained();
            $t->string('kind', 8);                                 // web or app
            $t->text('address');                                   // subscription or token, encrypted
            $t->char('hash', 64)->unique();
            $t->string('lang', 2)->default('bn');
            $t->timestamps();
        });

        // Keys and choices of the super administrator. Encrypted, because some are secrets.
        Schema::create('system_settings', function (Blueprint $t) {
            $t->string('key', 40)->primary();
            $t->longText('value');
            $t->timestamps();
        });

        foreach (DB::table('plans')->get() as $plan) {
            $large = $plan->code !== 'starter';
            $features = json_decode($plan->features, true) + ['offers' => $large, 'loyalty' => $large, 'delivery' => $large, 'staff_pay' => $large, 'branches' => $plan->code === 'enterprise'];
            $limits = json_decode($plan->limits, true) + ['branches' => $plan->code === 'enterprise' ? 5 : 1];
            DB::table('plans')->where('id', $plan->id)->update(['features' => json_encode($features), 'limits' => json_encode($limits)]);
        }
        AppendOnlyTables::guard(self::LEDGERS);
    }

    public function down(): void
    {
        Schema::disableForeignKeyConstraints();
        foreach (['system_settings', 'push_targets', 'notices', 'pay_entries', 'attendances', 'workers', 'deliveries', 'point_entries', 'offers'] as $table) {
            Schema::dropIfExists($table);
        }
        Schema::enableForeignKeyConstraints();
        Schema::table('users', fn (Blueprint $t) => $t->dropColumn('notices_seen'));
        Schema::table('branches', fn (Blueprint $t) => $t->dropColumn('address'));
        Schema::table('customers', function (Blueprint $t) {
            $t->dropUnique(['shop_id', 'member_no']);
            $t->dropColumn(['member_no', 'member_until', 'no_messages']);
        });
        Schema::table('sale_items', fn (Blueprint $t) => $t->dropColumn(['vat_bp', 'vat', 'offer_off', 'offer_id']));
        Schema::table('sales', fn (Blueprint $t) => $t->dropColumn(['vat', 'buyer_bin']));
        Schema::table('products', fn (Blueprint $t) => $t->dropColumn('vat_bp'));
    }
};
