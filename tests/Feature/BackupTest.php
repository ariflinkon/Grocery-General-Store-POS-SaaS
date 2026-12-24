<?php

namespace Tests\Feature;

use App\Models\Shop;
use App\Models\SystemSetting;
use App\Models\User;
use App\Services\Backup;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabaseState;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class BackupTest extends TestCase
{
    /** Putting a backup back changes the schema for a moment, which cannot happen inside the usual test transaction. */
    public function beginDatabaseTransaction(): void {}

    protected function tearDown(): void
    {
        RefreshDatabaseState::$migrated = false;
        RefreshDatabaseState::$inMemoryConnections = [];
        parent::tearDown();
    }

    public function test_a_backup_brings_everything_back(): void
    {
        $s = $this->shop();
        $p = $this->product($s['owner']);
        $this->buy($s['owner'], $p, 10_000, 50_000);
        $this->sync($s['cashier'], $this->bill($s['cashier'], $p, 1500));
        SystemSetting::put('texts', ['due' => 'x']);
        $folder = sys_get_temp_dir().'/pos-backup-'.Str::random(6);
        $backup = new Backup($folder);
        $made = $backup->make();
        $before = $this->as($s['owner'])->getJson('/api/v1/catalog')->json('products');
        $this->sync($s['cashier'], $this->bill($s['cashier'], $p, 1500));
        User::query()->update(['name' => 'ভুল']);
        $this->assertSame($made['rows'], $backup->restore($made['file']));
        $this->assertSame($before, $this->as($s['owner'])->getJson('/api/v1/catalog')->json('products'));
        $this->assertSame('মালিক', Shop::query()->first()->users()->first()->name);
        $this->assertSame(['due' => 'x'], SystemSetting::read('texts'));
        // The ledgers are guarded again.
        try {
            DB::table('stock_movements')->delete();
            $this->fail('A ledger was emptied.');
        } catch (QueryException) {
            $this->assertGreaterThan(0, DB::table('stock_movements')->count());
        }
        file_put_contents("$folder/cut.gz", substr(file_get_contents($made['file']), 0, 600));
        try {
            $backup->restore("$folder/cut.gz");
            $this->fail('A cut-off file was accepted.');
        } catch (\Throwable) {
            $this->assertSame('মালিক', Shop::query()->first()->users()->first()->name);
        }
        array_map(unlink(...), glob("$folder/*"));
        rmdir($folder);
    }

    public function test_a_closed_shop_can_be_removed_and_its_neighbour_stays(): void
    {
        $a = $this->shop('রহিম স্টোর');
        $b = $this->shop('করিম স্টোর');
        foreach ([$a, $b] as $s) {
            $p = $this->product($s['owner']);
            $this->buy($s['owner'], $p, 10_000, 50_000);
            $this->sync($s['cashier'], $this->bill($s['cashier'], $p, 1500));
        }
        $gone = Shop::query()->where('name', 'রহিম স্টোর')->first();
        $this->artisan('pos:remove-shop', ['uuid' => $gone->uuid, '--name' => 'করিম স্টোর'])->assertExitCode(1);
        $this->assertSame(2, DB::table('sales')->count());
        $this->artisan('pos:remove-shop', ['uuid' => $gone->uuid, '--name' => 'রহিম স্টোর'])->assertExitCode(0);
        foreach (['sales', 'sale_items', 'products', 'stock_movements', 'users'] as $table) {
            $this->assertSame(0, DB::table($table)->where('shop_id', $gone->id)->count(), $table);
            $this->assertGreaterThan(0, DB::table($table)->count(), $table);
        }
        $left = User::query()->pluck('id');
        $this->assertSame(0, DB::table('personal_access_tokens')->whereNotIn('tokenable_id', $left)->count());
        $this->assertGreaterThan(0, DB::table('personal_access_tokens')->count());
        $this->assertSame(['করিম স্টোর'], Shop::query()->pluck('name')->all());
        $this->expectException(QueryException::class);
        DB::table('stock_movements')->delete();
    }

    public function test_the_privacy_page_names_only_what_is_on(): void
    {
        config(['pos.support_email' => 'help@example.com']);
        $this->get('/privacy')->assertOk()->assertSee('help@example.com')->assertDontSee('Anthropic')->assertDontSee('GeckoX');
        $this->get('/privacy?lang=en')->assertOk()->assertSee('Permissions on the phone');
    }
}
