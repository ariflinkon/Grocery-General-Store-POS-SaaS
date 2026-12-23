<?php

namespace Tests\Feature;

use App\Domain\Offers;
use App\Jobs\SendPush;
use App\Models\AuditLog;
use App\Models\Batch;
use App\Models\CashEntry;
use App\Models\Notice;
use App\Models\PointEntry;
use App\Models\Sale;
use App\Models\StockMovement;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Str;
use Tests\TestCase;

class GrowthTest extends TestCase
{
    private function settings(array $s, array $settings): void
    {
        $this->as($s['owner'])->putJson('/api/v1/settings', ['name' => 'রহিম স্টোর', 'settings' => $settings])->assertOk();
        $s['shop']->refresh();
    }

    private function days(string $token): array
    {
        $day = now('Asia/Dhaka')->toDateString();

        return $this->as($token)->getJson("/api/v1/reports/days?from=$day&to=$day")->assertOk()->json('days.0');
    }

    public function test_offers_give_the_same_as_the_app_says(): void
    {
        foreach (json_decode(file_get_contents(resource_path('shared/offer-vectors.json')), true) as $case) {
            $this->assertSame($case['expect'], array_map(fn ($r) => [$r['off'], $r['offer_id']], Offers::apply($case['lines'], $case['offers'])), $case['name']);
        }
    }

    public function test_an_offer_is_not_the_discount_of_the_cashier_and_ends_when_it_is_ended(): void
    {
        $s = $this->shop();
        $p = $this->product($s['owner']);
        $this->buy($s['owner'], $p, 10_000, 50_000);
        $offer = $this->as($s['owner'])->postJson('/api/v1/offers', ['name' => 'ঈদ', 'kind' => 'percent', 'rule' => ['bp' => 2000, 'product_ids' => [$p['id']]], 'starts_on' => now('Asia/Dhaka')->toDateString()])->assertOk()->json('offers.0');
        $this->assertCount(1, $this->as($s['cashier'])->getJson('/api/v1/catalog')->json('offers'));
        // 1 kg of 68 taka, 20% off: far over the cashier's own 5%.
        $this->assertSame('stored', $this->sync($s['cashier'], $this->bill($s['cashier'], $p, 1000, line: ['discount' => 1360, 'offer' => 1360]))[0]['status']);
        // More than the offer gives is the cashier's own discount.
        $this->assertSame('discount_limit', $this->sync($s['cashier'], $this->bill($s['cashier'], $p, 1000, line: ['discount' => 3000, 'offer' => 3000]))[0]['error']['code']);
        $made = $this->bill($s['cashier'], $p, 1000, line: ['discount' => 1360, 'offer' => 1360]);
        $this->travel(10)->minutes();
        $this->as($s['owner'])->postJson("/api/v1/offers/{$offer['id']}/end")->assertOk();
        $this->travel(10)->minutes();
        $late = $this->bill($s['cashier'], $p, 1000, line: ['discount' => 1360, 'offer' => 1360]);
        [$a, $b] = $this->sync($s['cashier'], $made, $late);
        $this->assertSame('stored', $a['status'], 'made offline while it ran');
        $this->assertSame('discount_limit', $b['error']['code']);
        $this->assertSame([2, 2720], [$this->as($s['owner'])->getJson('/api/v1/offers')->json('offers.0.bills'), $this->getJson('/api/v1/offers')->json('offers.0.off')]);
        $this->as($s['cashier'])->postJson('/api/v1/offers', [])->assertForbidden();
    }

    public function test_an_offer_for_members_needs_a_member(): void
    {
        $s = $this->shop();
        $p = $this->product($s['owner']);
        $c = $this->postJson('/api/v1/customers', ['uuid' => (string) Str::uuid(), 'name' => 'সালমা'])->json('customer');
        $this->postJson('/api/v1/offers', ['name' => 'মেম্বার', 'kind' => 'percent', 'members_only' => true, 'rule' => ['bp' => 1000], 'starts_on' => '2026-01-01'])->assertOk();
        $bill = fn () => $this->bill($s['cashier'], $p, 1000, ['customer' => ['uuid' => $c['uuid']]], ['discount' => 680, 'offer' => 680]);
        $this->assertSame('discount_limit', $this->sync($s['cashier'], $bill())[0]['error']['code']);
        $no = $this->as($s['cashier'])->postJson("/api/v1/customers/{$c['id']}/member", ['member' => true])->assertOk()->json('member_no');
        $this->assertSame('100001', $no);
        $this->assertSame('stored', $this->sync($s['cashier'], $bill())[0]['status']);
        $this->as($s['owner'])->postJson("/api/v1/customers/{$c['id']}/member", ['member' => true, 'member_until' => '2026-01-31'])->assertOk();
        $this->assertSame('discount_limit', $this->sync($s['cashier'], $bill())[0]['error']['code']);
    }

    public function test_points_are_earned_used_and_given_back(): void
    {
        $s = $this->shop();
        $p = $this->product($s['owner']);
        $this->settings($s, ['points' => true, 'point_per' => 10000, 'point_value' => 100]);
        $c = $this->postJson('/api/v1/customers', ['uuid' => (string) Str::uuid(), 'name' => 'সালমা'])->json('customer');
        $who = ['customer' => ['uuid' => $c['uuid']]];
        $this->sync($s['cashier'], $this->bill($s['cashier'], $p, 10_000, $who));                    // 680 taka: 6 points
        $points = fn () => $this->as($s['owner'])->getJson("/api/v1/customers/{$c['id']}/points")->json('points');
        $this->assertSame(6, $points());
        $pay = function (int $byPoints) use ($s, $p, $who) {
            $b = $this->bill($s['cashier'], $p, 2_000, $who);                                         // 136 taka
            $b['payments'] = [['method' => 'points', 'amount' => $byPoints], ['method' => 'cash', 'amount' => $b['total'] - $byPoints]];

            return $this->sync($s['cashier'], $b)[0];
        };
        $this->assertSame('points_short', $pay(700)['error']['code']);
        $this->assertSame('points_invalid', $pay(550)['error']['code']);
        $done = $pay(600);
        $this->assertSame('stored', $done['status']);
        $this->assertSame(1, $points());                                                              // 6 used, 130 taka earned 1
        $this->assertSame(600, $this->days($s['owner'])['points']);
        $this->assertSame(68000 + 13600 - 600, $this->days($s['owner'])['net']);
        $item = $this->getJson("/api/v1/sales/{$done['id']}")->json('sale.items.0.id');
        $this->postJson("/api/v1/sales/{$done['id']}/return", ['uuid' => (string) Str::uuid(), 'method' => 'cash', 'items' => [['sale_item_id' => $item, 'qty' => 2000]]])->assertJsonPath('error.code', 'points_not_back');
        $this->postJson("/api/v1/sales/{$done['id']}/void", ['reason' => 'ভুল'])->assertOk();
        $this->assertSame(6, $points());
        // Goods that come back take their points along.
        $first = $this->inShop($s['shop'], fn () => Sale::query()->with('items')->orderBy('id')->first());
        $this->postJson("/api/v1/sales/{$first->id}/return", ['uuid' => (string) Str::uuid(), 'method' => 'cash', 'items' => [['sale_item_id' => $first->items[0]->id, 'qty' => 5000]]])->assertOk();
        $this->assertSame(3, $points());
        $this->inShop($s['shop'], fn () => $this->assertThrows(fn () => PointEntry::query()->first()->update(['points' => 999])));
    }

    public function test_vat_is_inside_the_price_and_off_until_the_owner_says(): void
    {
        $s = $this->shop();
        $p = $this->product($s['owner'], [], ['retail' => 10500]);
        $free = $this->product($s['owner'], ['vat_bp' => 0], ['retail' => 10500]);
        $sale = fn (array $r) => $this->as($s['owner'])->getJson('/api/v1/sales/'.$r[0]['id'])->json('sale');
        $this->assertNull($sale($this->sync($s['cashier'], $this->bill($s['cashier'], $p, 1000)))['vat']);
        $this->as($s['owner'])->putJson('/api/v1/settings', ['name' => 'রহিম', 'settings' => ['vat' => true]])->assertJsonPath('error.code', 'bin_needed');
        $this->settings($s, ['vat' => true, 'vat_bp' => 500, 'vat_bin' => '001234567-0101']);
        $b = $this->bill($s['cashier'], $p, 1000, ['buyer_bin' => '009999999-0101']);
        $row = $sale($this->sync($s['cashier'], $b));
        $this->assertSame([10500, 500, 500, '009999999-0101'], [$row['total'], $row['vat'], $row['items'][0]['vat_bp'], $row['buyer_bin']]);
        $this->assertSame(0, $sale($this->sync($s['cashier'], $this->bill($s['cashier'], $free, 1000)))['vat']);
        // The rate on the printed receipt stays, also when the owner changed it before the bill arrived.
        $this->settings($s, ['vat_bp' => 1500]);
        $this->assertSame(500, $sale($this->sync($s['cashier'], $this->bill($s['cashier'], $p, 1000, line: ['vat_bp' => 500])))['vat']);
        $this->as($s['owner'])->postJson("/api/v1/sales/{$row['id']}/return", ['uuid' => (string) Str::uuid(), 'method' => 'cash', 'items' => [['sale_item_id' => $row['items'][0]['id'], 'qty' => 1000]]])->assertOk();
        $day = now('Asia/Dhaka')->toDateString();
        $this->assertEquals([['bp' => 0, 'net' => 10500, 'vat' => 0], ['bp' => 500, 'net' => 10500, 'vat' => 500]], $this->getJson("/api/v1/reports/vat?from=$day&to=$day")->json('rates'));
    }

    public function test_money_on_delivery_reaches_the_drawer_only_with_the_rider(): void
    {
        $s = $this->shop();
        $p = $this->product($s['owner']);
        $cod = function (string $token, bool $address = true) use ($p) {
            $b = $this->bill($token, $p, 1000);
            $b['payments'] = [['method' => 'cod', 'amount' => $b['total']]];
            $address && $b['delivery'] = ['name' => 'সালমা', 'phone' => '01711000000', 'address' => 'তিন তলা', 'charge' => 3000];

            return $this->sync($token, $b)[0];
        };
        $this->assertSame('cod_needs_delivery', $cod($s['cashier'], false)['error']['code']);
        $a = $cod($s['cashier']);
        $b = $cod($s['cashier']);
        $cash = fn () => $this->inShop($s['shop'], fn () => (int) CashEntry::query()->where('account', 'cash')->sum('amount'));
        $this->assertSame(0, $cash());
        $rows = $this->as($s['cashier'])->getJson('/api/v1/deliveries')->assertOk()->json('deliveries');
        $this->assertSame(['waiting', 6800, 3000], [$rows[0]['status'], $rows[0]['cod'], $rows[0]['charge']]);
        $this->as($s['owner'])->postJson("/api/v1/sales/{$a['id']}/return", ['uuid' => (string) Str::uuid(), 'method' => 'cash', 'items' => [['sale_item_id' => 1, 'qty' => 1]]])->assertJsonPath('error.code', 'delivery_open');
        $this->as($s['cashier'])->postJson("/api/v1/deliveries/{$rows[0]['id']}", ['to' => 'out', 'rider' => 'রাজু'])->assertOk();
        $this->postJson("/api/v1/deliveries/{$rows[0]['id']}", ['to' => 'done', 'account' => 'cash'])->assertOk();
        $this->postJson("/api/v1/deliveries/{$rows[0]['id']}", ['to' => 'done', 'account' => 'cash'])->assertJsonPath('error.code', 'delivery_closed');
        $this->assertSame(9800, $cash());
        $this->postJson("/api/v1/deliveries/{$rows[1]['id']}", ['to' => 'back', 'reason' => 'নেয়নি'])->assertForbidden();
        $this->as($s['manager'])->postJson("/api/v1/deliveries/{$rows[1]['id']}", ['to' => 'back', 'reason' => 'নেয়নি'])->assertOk();
        $day = $this->days($s['owner']);
        $this->assertSame([1, 6800, 3000], [$day['bills'], $day['net'], $day['other']]);
        $this->assertSame(9800, $cash());
        // A delivered bill that is cancelled later gives the money back.
        $this->postJson("/api/v1/sales/{$a['id']}/void", ['reason' => 'ভুল'])->assertOk();
        $this->assertSame(3000, $cash());
        $this->inShop($s['shop'], fn () => $this->assertSame('void', Sale::query()->find($b['id'])->status));
    }

    public function test_goods_move_to_another_branch_with_their_cost_and_expiry(): void
    {
        $s = $this->shop();
        $p = $this->product($s['owner']);
        $this->buy($s['owner'], $p, 50_000, 300_000, ['expiry' => '2027-06-01']);
        $branches = $this->as($s['owner'])->postJson('/api/v1/branches', ['name' => 'বাজার শাখা'])->assertOk()->json('branches');
        $to = $branches[1]['id'];
        $send = fn (int $qty) => $this->as($s['owner'])->postJson('/api/v1/stock/transfer', ['uuid' => (string) Str::uuid(), 'to_branch_id' => $to, 'items' => [['product_id' => $p['id'], 'qty' => $qty]]]);
        $send(20_000)->assertOk();
        $send(40_000)->assertJsonPath('error.code', 'not_enough_stock');
        $this->inShop($s['shop'], function () use ($to) {
            $b = Batch::query()->where('branch_id', $to)->sole();
            $this->assertSame([20_000, 120_000, '2027-06-01'], [$b->qty_on_hand, $b->cost_on_hand, $b->expiry->format('Y-m-d')]);
            $this->assertSame(0, (int) StockMovement::query()->whereIn('type', ['transfer_in', 'transfer_out'])->sum('cost'));
        });
        $stock = fn (string $token) => $this->as($token)->getJson('/api/v1/catalog')->json('products.0.stock');
        $this->assertSame(30_000, $stock($s['owner']));
        $devices = collect($this->getJson('/api/v1/staff')->json('devices'));
        $code = $this->devices[$s['cashier']]['code'];
        $this->putJson('/api/v1/devices/'.$devices->firstWhere('code', $code)['id'], ['revoked' => false, 'branch_id' => $to])->assertOk();
        $this->assertSame(20_000, $stock($s['cashier']));
        // The branch sells its own batch, and its report shows only that.
        $this->sync($s['cashier'], $this->bill($s['cashier'], $p, 1_500));
        $this->assertSame(18_500, $stock($s['cashier']));
        $this->assertSame(30_000, $stock($s['owner']));
        $day = now('Asia/Dhaka')->toDateString();
        $this->assertSame([10200, 9000], array_values($this->getJson("/api/v1/reports/days?from=$day&to=$day&branch=$to")->json('days.0') ? collect($this->getJson("/api/v1/reports/days?from=$day&to=$day&branch=$to")->json('days.0'))->only(['net', 'cost'])->all() : []));
        $this->assertSame(0, $this->getJson("/api/v1/reports/days?from=$day&to=$day&branch={$branches[0]['id']}")->json('days.0.net'));
        // A count in the branch is compared with the branch, not with the whole shop.
        $this->as($s['owner'])->postJson('/api/v1/stock/audit', ['uuid' => (string) Str::uuid(), 'items' => [['product_id' => $p['id'], 'counted' => 30_000]]])->assertJsonPath('document.meta.items.0.difference', 0);
        Artisan::call('ledger:verify');
        $this->assertStringContainsString('matches', Artisan::output());
    }

    public function test_the_smaller_packages_do_not_have_these_things(): void
    {
        $s = $this->shop(plan: 'starter');
        $this->as($s['owner'])->postJson('/api/v1/offers', [])->assertJsonPath('error.code', 'not_in_plan');
        $this->postJson('/api/v1/branches', ['name' => 'x'])->assertJsonPath('error.code', 'limit_branches');
        $this->postJson('/api/v1/team', ['name' => 'x', 'salary' => 1])->assertJsonPath('error.code', 'not_in_plan');
        $p = $this->product($s['owner']);
        $b = $this->bill($s['owner'], $p, 1000);
        $b['payments'][0]['method'] = 'cod';
        $b['delivery'] = ['name' => 'x', 'address' => 'y'];
        $this->assertSame('not_in_plan', $this->sync($s['owner'], $b)[0]['error']['code']);
    }

    public function test_attendance_and_pay(): void
    {
        $s = $this->shop();
        $today = now('Asia/Dhaka')->toDateString();
        $month = substr($today, 0, 7);
        $me = $this->devices[$s['cashier']]['user'];
        $w = $this->as($s['owner'])->postJson('/api/v1/team', ['name' => 'সুমি', 'salary' => 1_200_000, 'user_id' => $me])->assertOk()->json('workers.0');
        $this->as($s['cashier'])->getJson('/api/v1/team')->assertForbidden();
        $this->assertNotNull($this->postJson('/api/v1/team/clock')->assertOk()->json('worker.in'));
        $this->assertNotNull($this->postJson('/api/v1/team/clock', ['go' => true])->json('worker.out'));
        $this->assertSame('here', $this->as($s['manager'])->getJson('/api/v1/team')->json("workers.0.days.$today.status"));
        $this->postJson('/api/v1/team/days', ['day' => $today, 'rows' => [['worker_id' => $w['id'], 'status' => 'half']]])->assertOk()->assertJsonPath("workers.0.days.$today.status", 'half');
        $pay = fn (array $x) => $this->as($s['owner'])->postJson("/api/v1/team/{$w['id']}/pay", $x + ['uuid' => (string) Str::uuid()]);
        $this->as($s['manager'])->postJson("/api/v1/team/{$w['id']}/pay", [])->assertForbidden();
        $pay(['type' => 'paid', 'amount' => 200_000, 'account' => 'cash'])->assertOk();                 // an advance
        $pay(['type' => 'earned', 'amount' => 1_200_000, 'month' => $month])->assertOk();
        $pay(['type' => 'earned', 'amount' => 1_200_000, 'month' => $month])->assertJsonPath('error.code', 'month_done');
        $this->assertSame(1_000_000, $this->getJson('/api/v1/team')->json('workers.0.owed'));
        $this->assertSame(200_000, $this->days($s['owner'])['expense']);
    }

    public function test_the_owner_is_told_what_others_do_but_not_what_the_owner_does(): void
    {
        Bus::fake([SendPush::class]);
        $s = $this->shop();
        $p = $this->product($s['owner']);
        $this->buy($s['owner'], $p, 10_000, 50_000);
        $kinds = fn () => $this->inShop($s['shop'], fn () => Notice::query()->orderBy('id')->pluck('kind')->all());
        $id = $this->sync($s['owner'], $this->bill($s['owner'], $p, 1000))[0]['id'];
        $this->postJson("/api/v1/sales/$id/void", ['reason' => 'x'])->assertOk();
        $this->assertSame([], $kinds());
        $id = $this->sync($s['manager'], $this->bill($s['manager'], $p, 1000, ['discount' => 2000]))[0]['id'];
        $this->postJson("/api/v1/sales/$id/void", ['reason' => 'ভুল বিল'])->assertOk();
        $this->postJson('/api/v1/products/prices', ['prices' => [['unit_id' => $p['units'][0]['id'], 'retail' => 7000]]])->assertOk();
        $this->postJson('/api/v1/stock/damage', ['uuid' => (string) Str::uuid(), 'product_id' => $p['id'], 'qty' => 500, 'reason' => 'ভেজা'])->assertOk();
        $this->assertSame(['discount', 'void', 'price', 'stock'], $kinds());
        Bus::assertDispatchedAfterResponse(SendPush::class, 4);
        $list = $this->as($s['owner'])->getJson('/api/v1/notices')->assertOk();
        $this->assertSame(4, $list->json('new'));
        $this->assertStringContainsString('ভুল বিল', $list->json('notices.2.body_bn'));
        $this->postJson('/api/v1/notices/seen')->assertOk();
        $this->assertSame(0, $this->getJson('/api/v1/notices')->json('new'));
        $this->settings($s, ['mute' => ['price']]);
        $this->as($s['manager'])->postJson('/api/v1/products/prices', ['prices' => [['unit_id' => $p['units'][0]['id'], 'retail' => 7100]]])->assertOk();
        $this->assertCount(4, $kinds());
        $this->getJson('/api/v1/notices')->assertForbidden();
        $log = $this->as($s['owner'])->getJson('/api/v1/audit')->assertOk()->json('log');
        $this->assertContains('price.change', array_column($log, 'action'));
        $this->assertSame(AuditLog::query()->where('shop_id', $s['shop']->id)->count(), count($log));
    }

    public function test_the_evening_message_comes_once_at_the_chosen_hour(): void
    {
        $s = $this->shop();
        $p = $this->product($s['owner']);
        $this->buy($s['owner'], $p, 10_000, 50_000);
        $this->sync($s['cashier'], $this->bill($s['cashier'], $p, 1000));
        $told = fn () => $this->inShop($s['shop'], fn () => Notice::query()->where('kind', 'summary')->get());
        $this->artisan('pos:summaries', ['--hour' => 21])->assertSuccessful();
        $this->assertCount(0, $told());
        $this->artisan('pos:summaries', ['--hour' => 22])->assertSuccessful();
        $this->artisan('pos:summaries', ['--hour' => 22])->assertSuccessful();
        $this->assertCount(1, $told());
        $this->assertStringContainsString('লাভ ৳১৮', $told()[0]->body_bn);
    }

    public function test_push_goes_only_to_known_push_services(): void
    {
        $s = $this->shop();
        $to = fn (string $url) => $this->as($s['owner'])->postJson('/api/v1/notices/push', ['kind' => 'web', 'address' => json_encode(['endpoint' => $url, 'keys' => ['p256dh' => 'x', 'auth' => 'y']])]);
        foreach (['http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://evil.example/fcm.googleapis.com', 'https://fcm.googleapis.com.evil.example/x', 'https://fcm.googleapis.com:8080/x'] as $bad) {
            $to($bad)->assertJsonPath('error.code', 'push_unknown');
        }
        $to('https://fcm.googleapis.com/fcm/send/abc')->assertOk();
        $this->assertTrue($this->getJson('/api/v1/notices')->json('push'));
        $this->postJson('/api/v1/notices/push', [])->assertOk();
        $this->assertFalse($this->getJson('/api/v1/notices')->json('push'));
    }

    public function test_reports_by_product_seller_and_month_agree_with_the_days(): void
    {
        $s = $this->shop();
        $p = $this->product($s['owner'], ['category' => 'চাল']);
        $idle = $this->product($s['owner']);
        $this->buy($s['owner'], $p, 50_000, 300_000);
        $this->buy($s['owner'], $idle, 10_000, 40_000);
        $id = $this->sync($s['cashier'], $this->bill($s['cashier'], $p, 1500), $this->bill($s['cashier'], $p, 2000))[0]['id'];
        $item = $this->as($s['owner'])->getJson("/api/v1/sales/$id")->json('sale.items.0.id');
        $this->postJson("/api/v1/sales/$id/return", ['uuid' => (string) Str::uuid(), 'method' => 'cash', 'items' => [['sale_item_id' => $item, 'qty' => 500]]])->assertOk();
        $day = now('Asia/Dhaka')->toDateString();
        $q = "from=$day&to=$day";
        $products = collect($this->getJson("/api/v1/reports/products?$q")->assertOk()->json('products'))->keyBy('id');
        $this->assertSame(['চাল', 3000, 20400, 18000, 2400, 47000, 0], array_values(collect($products[$p['id']])->only(['category', 'qty', 'net', 'cost', 'profit', 'stock', 'idle'])->all()));
        $this->assertNull($products[$idle['id']]['idle']);
        $days = $this->days($s['owner']);
        $this->assertSame([20400, 18000], [$days['net'], $days['cost']]);
        $month = $this->getJson("/api/v1/reports/months?$q")->json('months.0');
        $this->assertSame([substr($day, 0, 7), $days['profit']], [$month['date'], $month['profit']]);
        $this->assertSame([2, 23800], [$this->getJson("/api/v1/reports/sellers?$q")->json('sellers.0.bills'), $this->getJson("/api/v1/reports/sellers?$q")->json('sellers.0.sold')]);
        $this->as($s['cashier'])->getJson("/api/v1/reports/products?$q")->assertForbidden();
    }
}
