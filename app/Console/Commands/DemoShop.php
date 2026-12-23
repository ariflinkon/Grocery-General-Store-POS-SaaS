<?php

namespace App\Console\Commands;

use App\Domain\CashBook;
use App\Domain\Catalog;
use App\Domain\Dues;
use App\Domain\Sales;
use App\Domain\StockIn;
use App\Domain\Supply;
use App\Http\Controllers\Shop\ProductController;
use App\Models\Branch;
use App\Models\Customer;
use App\Models\Device;
use App\Models\DueEntry;
use App\Models\Plan;
use App\Models\Product;
use App\Models\Shop;
use App\Models\Supplier;
use App\Models\User;
use App\Support\Tenant;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Str;

/** A shop to look around in: six weeks of purchases, bills, dues and cash, all through the same code as a real shop. */
class DemoShop extends Command
{
    protected $signature = 'pos:demo {--password= : for all three people; made up when left out}';

    protected $description = 'Create the demo shop with an owner, a manager and a cashier';

    /** name in the ready list => [buying price of a sack, carton or piece lot, base quantity of it, retail of the main unit, days to expiry, supplier] */
    private const GOODS = [
        'মিনিকেট চাল' => [310000, 50000, 6800, null, 'নমুনা আড়ত'], 'নাজিরশাইল চাল' => [360000, 50000, 8000, null, 'নমুনা আড়ত'], 'মসুর ডাল (দেশি)' => [660000, 50000, 14500, null, 'নমুনা আড়ত'], 'চিনি (খোলা)' => [585000, 50000, 12500, null, 'নমুনা আড়ত'],
        'খোলা আটা' => [210000, 50000, 4800, null, 'নমুনা আড়ত'], 'লবণ ১ কেজি' => [360000, 100, 4200, 300, 'হক ট্রেডার্স'], 'ফার্মের ডিম (লাল)' => [288000, 300, 1100, 12, 'নমুনা আড়ত'], 'সয়াবিন তেল ১ লিটার' => [1700000, 100, 18900, 240, 'হক ট্রেডার্স'], 'গোসলের সাবান ১০০ গ্রাম' => [480000, 100, 5500, 500, 'হক ট্রেডার্স'], 'টোস্ট বিস্কুট' => [400000, 100, 5000, 20, 'হক ট্রেডার্স'], 'আলু' => [200000, 80000, 3000, null, 'নমুনা আড়ত'],
    ];

    private const SUPPLIERS = [
        'নমুনা আড়ত' => ['company' => 'চাল ডাল আলু ডিম'], 'হক ট্রেডার্স' => ['company' => 'তেল লবণ সাবান বিস্কুট', 'sr_name' => 'রাজু', 'visit_days' => [0, 2, 4]],
    ];

    public function handle(Catalog $catalog, StockIn $in, Sales $sales, CashBook $cash, Dues $dues, Supply $supply): int
    {
        $logins = ['owner' => ['মালিক রহিম', 'owner@demo.example'], 'manager' => ['ম্যানেজার করিম', 'manager@demo.example'], 'cashier' => ['ক্যাশিয়ার সুমি', 'cashier@demo.example']];
        if (User::query()->whereIn('email', array_column($logins, 1))->exists()) {
            $this->error('There is a demo shop already.');

            return 1;
        }
        $password = $this->option('password') ?: Str::password(12, symbols: false);
        mt_srand(7);
        try {
            Carbon::setTestNow($start = now('Asia/Dhaka')->subDays(40)->setTime(8, 30)->utc());
            $shop = Shop::create(['uuid' => (string) Str::uuid(), 'name' => 'ডেমো জেনারেল স্টোর', 'phone' => null, 'address' => 'নমুনা বাজার', 'plan_id' => Plan::query()->orderByDesc('sort')->value('id'), 'status' => 'active', 'access_until' => now()->addYears(2), 'settings' => []]);
            $people = [];
            foreach ($logins as $role => [$name, $email]) {
                $people[$role] = User::create(['shop_id' => $shop->id, 'name' => $name, 'email' => $email, 'password' => $password, 'role' => $role, 'discount_limit_bp' => $role === 'cashier' ? 200 : 0])->refresh();
            }
            Tenant::run($shop, $people['owner'], function () use ($catalog, $in, $sales, $cash, $dues, $supply, $people, $start) {
                Branch::create(['name' => 'মূল দোকান', 'is_default' => true]);
                $device = Device::create(['branch_id' => Tenant::branchId(), 'uuid' => (string) Str::uuid(), 'code' => 'A1', 'name' => 'ডেমো', 'platform' => 'web'])->refresh();
                $cash->open(200000);
                $goods = $this->goods($catalog, $in);
                $suppliers = Supplier::query()->pluck('id', 'name');
                $customers = $this->customers();
                Tenant::enter(Tenant::shop(), $people['cashier'], $device);
                $no = 0;
                for ($d = 0; $d <= 40; $d++) {
                    if ($d > 0 && $this->past($start->copy()->addDays($d))) {
                        Carbon::setTestNow($start->copy()->addDays($d));
                        $this->morning($d, $in, $cash, $dues, $supply, $customers, $suppliers);
                    }
                    for ($i = 0, $n = mt_rand(9, 15); $i < $n; $i++) {
                        $at = $start->copy()->addDays($d)->addMinutes(20 + intdiv($i * 720, $n) + mt_rand(0, 30));
                        if (! $this->past($at)) {
                            break;
                        }
                        Carbon::setTestNow($at);
                        $sales->record($this->bill($goods, $customers, 'A1-'.str_pad((string) ++$no, 6, '0', STR_PAD_LEFT), $people['cashier']), $device, $people['cashier']);
                    }
                    $night = $start->copy()->addDays($d)->addHours(13);
                    if ($this->past($night)) {
                        Carbon::setTestNow($night);
                        $this->night($d, $cash);
                    }
                }
            });
        } finally {
            Carbon::setTestNow();
        }
        $this->info('The demo shop is ready. Password for all: '.$password);
        foreach ($logins as $role => [, $email]) {
            $this->line("  $role: $email");
        }

        return 0;
    }

    /** By the real clock: the clock of the app stands on the day that is being made. */
    private function past(Carbon $at): bool
    {
        return $at->getTimestamp() <= time();
    }

    private function morning(int $day, StockIn $in, CashBook $cash, Dues $dues, Supply $supply, array $customers, Collection $suppliers): void
    {
        $cash->open($cash->lastCounted());
        $low = Product::query()->with('units')->get()->filter(fn (Product $p) => $p->stock_qty < self::GOODS[$p->name_bn][1] * 0.3);
        foreach ($low->groupBy(fn (Product $p) => self::GOODS[$p->name_bn][4]) as $supplier => $goods) {
            $this->buy($in, $supplier, $goods->all(), $day < 34);      // what came last is still to be paid
        }
        if ($day % 8 === 5) {
            $customer = $customers[intdiv($day, 8) % 4];
            $owed = $dues->owed($customer->id);
            $owed > 50000 && $dues->receive($customer->id, ['uuid' => (string) Str::uuid(), 'amount' => intdiv($owed, 200000) * 100000 + 50000, 'method' => $day % 16 === 5 ? 'cash' : 'bkash']);
        }
    }

    private function night(int $day, CashBook $cash): void
    {
        $write = fn (string $type, int $amount, ?string $category) => $cash->post('cash', $type, CashBook::MANUAL[$type] * $amount, ['uuid' => (string) Str::uuid(), 'category' => $category]);
        $write('expense', mt_rand(6, 20) * 1000, 'চা-নাশতা');
        $day % 7 === 3 && $write('expense', 35000, 'ভ্যান ভাড়া');
        $day % 30 === 9 && $write('expense', 145000, 'বিদ্যুৎ বিল');
        $over = $cash->expected($cash->current()) - 300000;
        $over > 100000 && $write('owner_out', intdiv($over, 100000) * 100000, null);
        $cash->close($cash->expected($cash->current()) - ($day % 11 === 6 ? 2000 : 0), null);
    }

    /** @param  list<Product>  $goods */
    private function buy(StockIn $in, string $supplier, array $goods, bool $paid): void
    {
        $items = array_map(function (Product $p) {
            [$cost, $qty, , $expiry] = self::GOODS[$p->name_bn];

            return ['product_id' => $p->id, 'unit_id' => $p->units->firstWhere('is_default', true)->id, 'qty' => $qty, 'cost' => $cost, 'expiry' => $expiry === null ? null : today()->addDays($expiry)->toDateString()];
        }, $goods);
        $in->purchase(['uuid' => (string) Str::uuid(), 'supplier' => ['name' => $supplier], 'paid' => $paid ? array_sum(array_column($items, 'cost')) : 0, 'paid_from' => 'bank', 'items' => $items]);
    }

    /** @return list<Product> */
    private function goods(Catalog $catalog, StockIn $in): array
    {
        $ready = array_values(array_filter(ProductController::readyList(), fn (array $r) => isset(self::GOODS[$r['bn']])));
        $catalog->addReady($ready);
        foreach (self::SUPPLIERS as $name => $more) {
            Supplier::create(['name' => $name] + $more);
        }
        $products = Product::query()->with('units')->get();
        foreach ($products as $p) {
            $catalog->setPrice($p->units->firstWhere('is_default', true), ['retail' => self::GOODS[$p->name_bn][2]]);
            $p->update(['low_stock' => (int) (self::GOODS[$p->name_bn][1] * 0.35)]);
        }
        app(CashBook::class)->post('bank', 'owner_in', 20000000, ['uuid' => (string) Str::uuid()]);
        foreach ($products->groupBy(fn (Product $p) => self::GOODS[$p->name_bn][4]) as $supplier => $lot) {
            $this->buy($in, $supplier, $lot->all(), true);
        }

        return Product::query()->with('units')->get()->all();
    }

    /** @return list<Customer> */
    private function customers(): array
    {
        return array_map(function (array $c) {
            $customer = Customer::create(['uuid' => (string) Str::uuid(), 'name' => $c[0], 'address' => $c[1], 'credit_limit' => $c[3], 'due_date' => $c[4] === null ? null : today('Asia/Dhaka')->addDays(40 + $c[4])->toDateString()])->refresh();
            $c[2] && DueEntry::create(['customer_id' => $customer->id, 'type' => 'opening', 'amount' => $c[2], 'user_id' => Tenant::user()->id, 'occurred_at' => now()]);

            return $customer;
        }, [['জামাল ভাই', 'মসজিদ গলি', 125000, null, -2], ['সালমা আপা', 'তিন তলা', 0, null, null], ['হোটেল আল-আমিন', 'বাজার রোড', 480000, 2500000, 0], ['কামরুল', 'রিকশা গ্যারেজ', 32000, null, 5]]);
    }

    /** @param  list<Product>  $goods */
    private function bill(array $goods, array $customers, string $memo, User $seller): array
    {
        $items = [];
        $sum = 0;
        foreach ((array) array_rand($goods, mt_rand(1, 4)) as $k) {
            $unit = $goods[$k]->units->firstWhere('is_default', true);
            $qty = $goods[$k]->base === 'pc' ? mt_rand(1, 6) : mt_rand(1, 8) * 250;
            $items[] = ['product_id' => $goods[$k]->id, 'unit_id' => $unit->id, 'qty' => $qty, 'unit_price' => $unit->retail, 'discount' => 0];
            $sum += intdiv(2 * $qty * $unit->retail + $unit->factor, 2 * $unit->factor);
        }
        $total = intdiv($sum + 50, 100) * 100;
        $kind = mt_rand(1, 10);
        $customer = $kind <= 2 ? $customers[array_rand($customers)] : null;

        return ['uuid' => (string) Str::uuid(), 'memo_no' => $memo, 'sold_at' => now()->toIso8601String(), 'seller_id' => $seller->id, 'tier' => 'retail', 'public_token' => Str::random(32), 'discount' => 0, 'rounding' => $total - $sum, 'total' => $total,
            'customer' => $customer === null ? null : ['uuid' => $customer->uuid], 'items' => $items, 'payments' => [['method' => $customer !== null ? 'due' : ($kind === 3 ? 'bkash' : 'cash'), 'amount' => $total]]];
    }
}
