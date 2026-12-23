<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Everything that belongs to the platform, not to one shop: administrators, look, packages, channels, shops and their people. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('admins', function (Blueprint $t) {
            $t->id();
            $t->string('name', 120);
            $t->string('email', 190)->unique();
            $t->string('password');
            $t->boolean('active')->default(true);
            $t->timestamps();
        });

        // Append-only: every save is a new row, so "back to the previous one" is always possible.
        Schema::create('brandings', function (Blueprint $t) {
            $t->id();
            $t->string('name_bn', 120);
            $t->string('name_en', 120);
            $t->string('logo_light')->nullable();   // for light backgrounds
            $t->string('logo_dark')->nullable();    // for dark backgrounds
            $t->string('icon')->nullable();
            $t->char('primary', 7);
            $t->char('accent', 7);
            $t->foreignId('admin_id')->nullable();
            $t->foreignId('reverted_from')->nullable();
            $t->timestamp('created_at')->nullable();
        });

        Schema::create('plans', function (Blueprint $t) {
            $t->id();
            $t->string('code', 40)->unique();       // the plan code on the licence panel
            $t->string('name_bn', 80);
            $t->string('name_en', 80);
            $t->unsignedInteger('sort')->default(0);
            $t->boolean('active')->default(true);
            $t->unsignedSmallInteger('trial_days')->default(0);
            $t->unsignedBigInteger('price_month')->nullable();   // paisa; null = not for sale yet
            $t->unsignedBigInteger('price_half')->nullable();
            $t->unsignedBigInteger('price_year')->nullable();
            $t->json('limits');
            $t->json('features');
            $t->json('channels');                   // {"sms":{"allowed":false,"quota":0},…}
            $t->timestamps();
        });

        Schema::create('channel_products', function (Blueprint $t) {
            $t->id();
            $t->string('code', 40)->unique();
            $t->string('name_bn', 120);
            $t->string('name_en', 120);
            $t->timestamps();
        });
        Schema::create('channel_switches', function (Blueprint $t) {
            $t->id();
            $t->string('product_code', 40);         // '*' is the master switch
            $t->string('channel', 30);
            $t->boolean('enabled')->default(false);
            $t->timestamps();
            $t->unique(['product_code', 'channel']);
        });
        Schema::create('channel_switch_logs', function (Blueprint $t) {
            $t->id();
            $t->foreignId('admin_id')->nullable();
            $t->string('product_code', 40);
            $t->string('channel', 30);
            $t->boolean('enabled');
            $t->timestamp('created_at')->nullable();
        });
        Schema::create('channel_providers', function (Blueprint $t) {
            $t->id();
            $t->string('channel', 30)->unique();
            $t->string('driver', 40);
            $t->text('config');                     // encrypted
            $t->timestamp('tested_at')->nullable(); // set only by a test message that went out
            $t->string('last_error')->nullable();
            $t->timestamps();
        });

        Schema::create('shops', function (Blueprint $t) {
            $t->id();
            $t->uuid()->unique();
            $t->string('name', 160);
            $t->string('phone', 20)->nullable();
            $t->string('address', 255)->nullable();
            $t->string('logo')->nullable();
            $t->string('bangla_qr')->nullable();
            $t->foreignId('plan_id')->nullable()->constrained();
            $t->string('status', 20)->default('trial');  // trial, active, expired, suspended
            $t->timestamp('access_until')->nullable();
            $t->string('source', 20)->default('local');  // local or geckox
            $t->unsignedBigInteger('geckox_user_id')->nullable()->unique();
            $t->string('geckox_license', 40)->nullable();
            $t->timestamp('access_checked_at')->nullable();
            $t->json('settings');
            $t->timestamps();
        });
        Schema::create('branches', function (Blueprint $t) {
            $t->id();
            $t->foreignId('shop_id')->constrained();
            $t->string('name', 120);
            $t->boolean('is_default')->default(false);
            $t->timestamps();
        });

        Schema::create('users', function (Blueprint $t) {
            $t->id();
            $t->foreignId('shop_id')->constrained();
            $t->string('name', 120);
            $t->string('email', 190)->nullable()->unique();
            $t->string('phone', 20)->nullable()->unique();
            $t->string('password')->nullable();      // null: enters only with the GeckoX account
            $t->string('role', 20);
            $t->unsignedInteger('discount_limit_bp')->default(0);  // 500 = 5%
            $t->boolean('active')->default(true);
            $t->unsignedBigInteger('geckox_user_id')->nullable()->unique();
            $t->timestamps();
        });
        Schema::create('devices', function (Blueprint $t) {
            $t->id();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('branch_id')->constrained();
            $t->uuid();
            $t->string('code', 6);                   // first part of every memo number
            $t->string('name', 120)->nullable();
            $t->string('platform', 20)->default('web');
            $t->timestamp('last_seen_at')->nullable();
            $t->timestamp('revoked_at')->nullable();
            $t->timestamps();
            $t->unique(['shop_id', 'code']);
            $t->unique(['shop_id', 'uuid']);
        });

        Schema::create('otp_codes', function (Blueprint $t) {
            $t->id();
            $t->foreignId('user_id')->constrained()->cascadeOnDelete();
            $t->string('code_hash');
            $t->string('sent_via', 20)->nullable();
            $t->unsignedTinyInteger('attempts')->default(0);
            $t->timestamp('expires_at');
            $t->timestamp('used_at')->nullable();
            $t->timestamp('created_at')->nullable();
        });
        // GeckoX's own messages to shop owners. Never a message of a shop to its customer.
        Schema::create('internal_messages', function (Blueprint $t) {
            $t->id();
            $t->uuid()->unique();
            $t->foreignId('user_id')->nullable();
            $t->string('purpose', 30);
            $t->string('channel', 20);
            $t->string('state', 20);
            $t->string('reason', 60)->nullable();
            $t->timestamp('created_at')->nullable();
        });
        // How often a share button was pressed. Whether it was sent cannot be known.
        Schema::create('share_events', function (Blueprint $t) {
            $t->id();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('user_id')->nullable();
            $t->string('kind', 30);
            $t->timestamp('created_at')->nullable();
            $t->index(['shop_id', 'created_at']);
        });
        Schema::create('audit_logs', function (Blueprint $t) {
            $t->id();
            $t->foreignId('shop_id')->nullable();
            $t->string('actor_type', 20);
            $t->unsignedBigInteger('actor_id')->nullable();
            $t->string('action', 60);
            $t->string('subject', 120)->nullable();
            $t->json('meta')->nullable();
            $t->timestamp('created_at')->nullable();
            $t->index(['shop_id', 'created_at']);
        });
    }

    public function down(): void
    {
        foreach (['audit_logs', 'share_events', 'internal_messages', 'otp_codes', 'devices', 'users', 'branches', 'shops', 'channel_providers', 'channel_switch_logs', 'channel_switches', 'channel_products', 'plans', 'brandings', 'admins'] as $table) {
            Schema::dropIfExists($table);
        }
    }
};
