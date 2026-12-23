<?php

namespace App\Console\Commands;

use App\Domain\CashBook;
use App\Domain\Catalog;
use App\Domain\Sales;
use App\Domain\StockIn;
use App\Http\Controllers\Shop\ProductController;
use App\Models\Branch;
use App\Models\Customer;
use App\Models\Device;
use App\Models\DueEntry;
use App\Models\Plan;
use App\Models\Product;
use App\Models\Shop;
use App\Models\User;
use App\Support\Tenant;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

/** A shop to look around in: a week of purchases, bills, dues and cash, all through the same code as a real shop. */
class DemoShop extends Command
{
    protected $signature = 'pos:demo {--password= : for all three people; made up when left out}';

    protected $description = 'Create the demo shop with an owner, a manager and a cashier';

    /** name in the ready list => [buying price of a sack, carton or piece lot, base quantity of it, retail of the main unit, days to expiry] */
    private const GOODS = [
        'মিনিকেট চাল' => [310000, 50000, 6800, null], 'নাজিরশাইল চাল' => [360000, 50000, 8000, null], 'মসুর ডাল (দেশি)' => [660000, 50000, 14500, null], 'চিনি (খোলা)' => [585000, 50000, 12500, null],
        'খোলা আটা' => [210000, 50000, 4800, null], 'লবণ ১ কেজি' => [360000, 100, 4200, 300], 'ফার্মের ডিম (লাল)' => [288000, 300, 1100, 12], 'সয়াবিন তেল ১ লিটার' => [1700000, 100, 18900, 240], 'গোসলের সাবান ১০০ গ্রাম' => [480000, 100, 5500, 500], 'টোস্ট বিস্কুট' => [400000, 100, 5000, 20], 'আলু' => [200000, 80000, 3000, null],
    ];

    public function handle(Catalog $catalog, StockIn $in, Sales $sales, CashBook $cash): int
    {
        $logins = ['owner' => ['মালিক রহিম', 'owner@demo.example'], 'manager' => ['ম্যানেজার করিম', 'manager@demo.example'], 'cashier' => ['ক্যাশিয়ার সুমি', 'cashier@demo.example']];
        if (User::query()->whereIn('email', array_column($logins, 1))->exists()) {
            $this->error('There is a demo shop already.');

            return 1;
        }
        $password = $this->option('password') ?: Str::password(12, symbols: false);
        mt_srand(7);
        try {
            Carbon::setTestNow($start = now('Asia/Dhaka')->subDays(6)->setTime(8, 30)->utc());
            $shop = Shop::create(['uuid' => (string) Str::uuid(), 'name' => 'ডেমো জেনারেল স্টোর', 'phone' => null, 'address' => 'নমুনা বাজার', 'plan_id' => Plan::query()->orderByDesc('sort')->value('id'), 'status' => 'active', 'access_until' => now()->addYear(), 'settings' => []]);
            $people = [];
            foreach ($logins as $role => [$name, $email]) {
                $people[$role] = User::create(['shop_id' => $shop->id, 'name' => $name, 'email' => $email, 'password' => $password, 'role' => $role, 'discount_limit_bp' => $role === 'cashier' ? 200 : 0])->refresh();
            }
            Tenant::run($shop, $people['owner'], function () use ($catalog, $in, $sales, $cash, $people, $start) {
                Branch::create(['name' => 'মূল দোকান', 'is_default' => true]);
                $device = Device::create(['branch_id' => Tenant::branchId(), 'uuid' => (string) Str::uuid(), 'code' => 'A1', 'name' => 'ডেমো', 'platform' => 'web'])->refresh();
                $cash->open(200000);
                $goods = $this->goods($catalog, $in);
                $customers = $this->customers();
                Tenant::enter(Tenant::shop(), $people['cashier'], $device);
                $no = 0;
                $days = (int) $start->diffInDays(Carbon::now()->addDays(6));
                for ($d = 0; $d <= $days; $d++) {
                    for ($i = 0, $n = mt_rand(9, 15); $i < $n; $i++) {
                        $at = $start->copy()->addDays($d)->addMinutes(20 + intdiv($i * 720, $n) + mt_rand(0, 30));
                        if ($at->isAfter(Carbon::createFromTimestamp(time()))) {
                            break;
                        }
                        Carbon::setTestNow($at);
                        $sales->record($this->bill($goods, $customers, 'A1-'.str_pad((string) ++$no, 6, '0', STR_PAD_LEFT), $people['cashier']), $device, $people['cashier']);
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

    /** @return list<Product> */
    private function goods(Catalog $catalog, StockIn $in): array
    {
        $ready = array_values(array_filter(ProductController::readyList(), fn (array $r) => isset(self::GOODS[$r['bn']])));
        $catalog->addReady($ready);
        $items = [];
        $products = Product::query()->with('units')->get();
        foreach ($products as $p) {
            [$cost, $qty, $retail, $expiry] = self::GOODS[$p->name_bn];
            $main = $p->units->firstWhere('is_default', true);
            $catalog->setPrice($main, ['retail' => $retail]);
            $p->update(['low_stock' => intdiv($qty, 5)]);
            $items[] = ['product_id' => $p->id, 'unit_id' => $main->id, 'qty' => $qty, 'cost' => $cost, 'expiry' => $expiry === null ? null : today()->addDays($expiry)->toDateString()];
        }
        $in->purchase(['uuid' => (string) Str::uuid(), 'supplier' => ['name' => 'নমুনা আড়ত'], 'paid' => 0, 'paid_from' => 'cash', 'items' => $items]);

        return Product::query()->with('units')->get()->all();
    }

    /** @return list<Customer> */
    private function customers(): array
    {
        return array_map(function (array $c) {
            $customer = Customer::create(['uuid' => (string) Str::uuid(), 'name' => $c[0], 'address' => $c[1]])->refresh();
            $c[2] && DueEntry::create(['customer_id' => $customer->id, 'type' => 'opening', 'amount' => $c[2], 'user_id' => Tenant::user()->id, 'occurred_at' => now()]);

            return $customer;
        }, [['জামাল ভাই', 'মসজিদ গলি', 125000], ['সালমা আপা', 'তিন তলা', 0], ['হোটেল আল-আমিন', 'বাজার রোড', 480000], ['কামরুল', 'রিকশা গ্যারেজ', 32000]]);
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
