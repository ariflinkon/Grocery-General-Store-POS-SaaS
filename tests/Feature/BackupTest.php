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
}
