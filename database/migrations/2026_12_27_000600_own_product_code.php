<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** GeckoX already has another product under geckox-grocery, so this one got a code of its own. */
return new class extends Migration
{
    private const TABLES = ['channel_products' => 'code', 'channel_switches' => 'product_code', 'channel_switch_logs' => 'product_code', 'channel_messages' => 'product_code'];

    public function up(): void
    {
        $this->rename('geckox-grocery', 'geckox-mudi');
    }

    public function down(): void
    {
        $this->rename('geckox-mudi', 'geckox-grocery');
    }

    private function rename(string $from, string $to): void
    {
        foreach (self::TABLES as $table => $column) {
            DB::table($table)->where($column, $from)->update([$column => $to]);
        }
    }
};
