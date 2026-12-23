<?php

use App\Models\Admin;
use App\Models\Shop;
use App\Services\Geckox;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schedule;

Artisan::command('pos:admin {email} {--name=Admin}', function (string $email) {
    $password = $this->secret('Password (at least 10 characters)');
    if (mb_strlen((string) $password) < 10) {
        $this->error('Too short.');

        return 1;
    }
    Admin::query()->updateOrCreate(['email' => mb_strtolower($email)], ['name' => $this->option('name'), 'password' => $password, 'active' => true]);
    $this->info("Administrator $email is ready.");
})->purpose('Create a super administrator, or set a new password');

Artisan::command('geckox:refresh', function (Geckox $geckox) {
    Shop::query()->where('source', 'geckox')->orderBy('access_checked_at')->limit(200)->get()->filter(fn (Shop $s) => $geckox->stale($s))->each(fn (Shop $s) => $geckox->refresh($s));
})->purpose('Read again what geckox.net says about the licences');

Artisan::command('ledger:verify', function () {
    $wrong = DB::select('select b.id from batches b left join (select batch_id, sum(qty) q, sum(cost) c from stock_movements group by batch_id) m on m.batch_id = b.id where b.qty_on_hand <> coalesce(m.q, 0) or b.cost_on_hand <> coalesce(m.c, 0)');
    $products = DB::select('select p.id from products p left join (select product_id, sum(qty) q from stock_movements group by product_id) m on m.product_id = p.id where p.stock_qty <> coalesce(m.q, 0)');
    if ($wrong === [] && $products === []) {
        $this->info('Every batch and product matches its ledger.');

        return 0;
    }
    $this->error('Differs from the ledger: batches '.implode(', ', array_column($wrong, 'id')).'; products '.implode(', ', array_column($products, 'id')));

    return 1;
})->purpose('Compare the kept stock numbers with the ledger');

Schedule::command('geckox:refresh')->everyFifteenMinutes()->withoutOverlapping();
Schedule::command('ledger:verify')->dailyAt('21:30');
