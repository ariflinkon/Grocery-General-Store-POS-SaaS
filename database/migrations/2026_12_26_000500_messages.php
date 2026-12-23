<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** The automatic channels. The tables stay empty for as long as the channels are off. */
return new class extends Migration
{
    public function up(): void
    {
        // What the owner chose: which message goes on its own, by which way and when.
        Schema::create('message_rules', function (Blueprint $t) {
            $t->id();
            $t->foreignId('shop_id')->constrained();
            $t->string('kind', 20);                          // receipt, due, statement, summary
            $t->string('channel', 30)->nullable();           // null: not on its own
            $t->unsignedTinyInteger('hour')->default(10);    // Dhaka
            $t->unsignedTinyInteger('day')->default(1);      // of the month, for the monthly bill
            $t->unsignedTinyInteger('every')->default(7);    // days between two reminders to the same person
            $t->timestamps();
            $t->unique(['shop_id', 'kind']);
        });
        Schema::create('channel_messages', function (Blueprint $t) {
            $t->id();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('plan_id')->nullable();            // the package at that time, for the report
            $t->foreignId('user_id')->nullable();            // null: sent on its own
            $t->foreignId('customer_id')->nullable();
            $t->string('product_code', 40);
            $t->string('kind', 20);
            $t->string('channel', 30);
            $t->string('to', 190);
            $t->json('vars');
            $t->string('once', 120);                         // the same message is never made twice
            $t->unsignedSmallInteger('parts')->default(1);
            $t->unsignedInteger('price_k')->default(0);      // paisa for a thousand parts
            $t->string('state', 12)->default('queued');      // queued, sending, sent, failed, dropped, over
            $t->unsignedTinyInteger('attempts')->default(0);
            $t->timestamp('next_at')->nullable();
            $t->string('reason', 190)->nullable();
            $t->string('provider_ref', 120)->nullable();
            $t->timestamp('sent_at')->nullable();
            $t->timestamps();
            $t->unique(['shop_id', 'once']);
            $t->index(['state', 'next_at']);
            $t->index(['shop_id', 'channel', 'created_at']);
            $t->index('created_at');
        });
        Schema::table('channel_providers', fn (Blueprint $t) => $t->unsignedInteger('price_k')->default(0));   // paisa for a thousand
        Schema::table('customers', fn (Blueprint $t) => $t->string('email', 190)->nullable());
        Schema::create('ai_uses', function (Blueprint $t) {
            $t->id();
            $t->foreignId('shop_id')->constrained();
            $t->foreignId('user_id')->nullable();
            $t->string('kind', 20);                          // question, paper
            $t->unsignedInteger('tokens_in')->default(0);
            $t->unsignedInteger('tokens_out')->default(0);
            $t->timestamp('created_at')->nullable();
            $t->index(['shop_id', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('ai_uses');
        Schema::table('customers', fn (Blueprint $t) => $t->dropColumn('email'));
        Schema::table('channel_providers', fn (Blueprint $t) => $t->dropColumn('price_k'));
        Schema::dropIfExists('channel_messages');
        Schema::dropIfExists('message_rules');
    }
};
