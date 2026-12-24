<?php

use App\Domain\Reports;
use App\Models\Admin;
use App\Models\Batch;
use App\Models\Product;
use App\Models\Shop;
use App\Models\User;
use App\Services\AutoMessages;
use App\Services\Backup;
use App\Services\Geckox;
use App\Services\Notices;
use App\Support\AppendOnlyTables;
use App\Support\Show;
use App\Support\Tenant;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schedule;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;

Artisan::command('pos:admin {email} {--name=Admin}', function (string $email) {
    $password = getenv('POS_ADMIN_PASSWORD') ?: $this->secret('Password (at least 10 characters)');
    if (mb_strlen((string) $password) < 10) {
        $this->error('Too short.');

        return 1;
    }
    Admin::query()->updateOrCreate(['email' => mb_strtolower($email)], ['name' => $this->option('name'), 'password' => $password, 'active' => true]);
    $this->info("Administrator $email is ready.");
})->purpose('Create a super administrator, or set a new password');

Artisan::command('pos:remove-shop {uuid} {--name= : the name of the shop, to be sure it is the right one}', function (string $uuid) {
    $shop = Shop::query()->where('uuid', $uuid)->first();
    if ($shop === null) {
        $this->error('There is no such shop.');

        return 1;
    }
    if (($this->option('name') ?? $this->ask("Everything of \"$shop->name\" goes, for good. Type the name of the shop")) !== $shop->name) {
        $this->error('The name differs. Nothing was removed.');

        return 1;
    }
    $tables = array_filter(array_column(Schema::getTables(Schema::getCurrentSchemaName()), 'name'), fn (string $t) => Schema::hasColumn($t, 'shop_id'));
    AppendOnlyTables::lifted(fn () => Schema::withoutForeignKeyConstraints(fn () => DB::transaction(function () use ($tables, $shop) {
        DB::table('personal_access_tokens')->where('tokenable_type', User::class)->whereIn('tokenable_id', DB::table('users')->where('shop_id', $shop->id)->select('id'))->delete();
        foreach ($tables as $table) {
            DB::table($table)->where('shop_id', $shop->id)->delete();
        }
        DB::table('shops')->where('id', $shop->id)->delete();
    })));
    Storage::disk('local')->deleteDirectory("papers/$shop->uuid");
    Storage::disk('uploads')->deleteDirectory("shops/$shop->uuid");
    $this->info('Removed. The nightly backups still hold it until they are replaced, within 14 days.');
})->purpose('Remove a closed shop and all its data, when its owner asks for that');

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

// The evening message. The hour is the shop's own choice, so this looks once an hour; a day is never told twice.
Artisan::command('pos:summaries {--hour= : as if it were this hour in Dhaka}', function (Notices $notices, Reports $reports, AutoMessages $messages) {
    $now = now('Asia/Dhaka');
    $hour = (int) ($this->option('hour') ?? $now->hour);
    Shop::query()->with('plan')->where('access_until', '>', now())->where('status', '!=', 'suspended')->lazyById()->filter(fn (Shop $s) => (int) $s->setting('summary_hour') === $hour)->each(function (Shop $shop) use ($now, $notices, $reports, $messages) {
        $owner = $shop->users()->where(['role' => 'owner', 'active' => true])->first();
        $owner && Tenant::run($shop, $owner, function () use ($shop, $now, $notices, $reports, $messages) {
            $low = Product::query()->where('active', true)->where('low_stock', '>', 0)->whereColumn('stock_qty', '<=', 'low_stock')->count();
            $old = Batch::query()->where('qty_on_hand', '>', 0)->whereNotNull('expiry')->where('expiry', '<=', $now->copy()->addDays(7)->toDateString())->distinct()->count('product_id');
            if ($low + $old > 0) {
                $notices->tell($shop, 'low', ['মাল তোলার সময় হয়েছে', 'Time to look at the stock'], Show::pair(fn (Show $s) => implode(' ', array_filter([
                    $low ? $s->digits($low).$s->t('টি মাল ফুরিয়ে আসছে।', ' items are running low.') : '',
                    $old ? $s->digits($old).$s->t('টি মালের মেয়াদ ৭ দিনের মধ্যে শেষ বা শেষ হয়ে গেছে।', ' items expire within 7 days or already have.') : '',
                ]))), 'stock', 'low:'.$now->toDateString());
            }
            $d = $reports->summary($now);
            if ($d['bills'] === 0 && $d['due_received'] === 0) {
                return;
            }
            $body = Show::pair(fn (Show $s) => $s->digits($d['bills']).$s->t('টি বিল', ' bills').', '.$s->t($d['profit'] < 0 ? 'ক্ষতি ' : 'লাভ ', $d['profit'] < 0 ? 'loss ' : 'profit ').$s->taka(abs($d['profit'])).'. '
                .$s->t('বাকি দিলেন ', 'Due given ').$s->taka($d['due_given']).$s->t(', আদায় ', ', received ').$s->taka($d['due_received']).'. '
                .match (true) {
                    $d['cash_gap'] === null => $s->t('ক্যাশ এখনো বন্ধ করা হয়নি।', 'The cash is not closed yet.'),
                    $d['cash_gap'] === 0 => $s->t('ক্যাশ মিলেছে।', 'The cash is right.'),
                    default => $s->t('ক্যাশে ', 'Cash ').$s->taka(abs($d['cash_gap'])).($d['cash_gap'] < 0 ? $s->t(' কম।', ' short.') : $s->t(' বেশি।', ' over.')),
                });
            $notices->tell($shop, 'summary', Show::pair(fn (Show $s) => $s->t('আজকের হিসাব: বিক্রি ', 'Today: sold ').$s->taka($d['net'])), $body, 'report', 'summary:'.$now->toDateString());
            $messages->summary($shop, (new Show)->t('বিক্রি ', '').(new Show)->taka($d['net']).', '.$body[0], $now->toDateString());
        });
    });
})->purpose('Tell owners about their day');

Artisan::command('pos:messages', fn (AutoMessages $messages) => $this->info($messages->work().' sent.'))->purpose('Send the automatic messages that are due');
Artisan::command('pos:plan-messages', fn (AutoMessages $messages) => $messages->plan(now('Asia/Dhaka')))->purpose('Write the reminders and monthly bills of this hour');

Artisan::command('pos:backup', function (Backup $backup) {
    $made = $backup->make();
    $this->info("{$made['rows']} rows in {$made['file']}");
})->purpose('Save the whole database into one file; the last 14 are kept');

Artisan::command('pos:restore {file}', function (Backup $backup, string $file) {
    if (! $this->confirm('Everything in the database is replaced by this backup. Go on?')) {
        return 1;
    }
    $this->info($backup->restore($file).' rows are back.');
})->purpose('Put a backup back');

Schedule::command('pos:messages')->everyMinute()->withoutOverlapping(10);
Schedule::command('pos:plan-messages')->hourlyAt(2);
Schedule::command('pos:backup')->dailyAt('20:30');   // 2:30 at night in Dhaka
Schedule::command('pos:summaries')->hourlyAt(5);
Schedule::command('geckox:refresh')->everyFifteenMinutes()->withoutOverlapping();
Schedule::command('ledger:verify')->dailyAt('21:30');
