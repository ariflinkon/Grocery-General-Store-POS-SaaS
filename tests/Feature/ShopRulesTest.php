<?php

namespace Tests\Feature;

use App\Mail\PlainMail;
use App\Models\Admin;
use App\Models\Batch;
use App\Models\CashEntry;
use App\Models\DueEntry;
use App\Models\Product;
use App\Models\Sale;
use App\Models\SaleReturn;
use App\Models\StockMovement;
use App\Models\User;
use App\Services\Geckox;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Laravel\Sanctum\PersonalAccessToken;
use Tests\TestCase;

class ShopRulesTest extends TestCase
{
    public function test_the_batch_that_expires_first_is_sold_first_and_an_expired_one_last(): void
    {
        $s = $this->shop();
        $p = $this->product($s['owner'], ['base' => 'pc'], ['name_bn' => 'পিস', 'factor' => 1, 'retail' => 5000]);
        $day = fn (int $n) => now('Asia/Dhaka')->addDays($n)->toDateString();
        $this->buy($s['owner'], $p, 10, 30_000, ['expiry' => $day(90)]);
        $this->buy($s['owner'], $p, 10, 20_000, ['expiry' => $day(10)]);
        $this->buy($s['owner'], $p, 10, 10_000, ['expiry' => $day(-1)]);
        $this->sync($s['owner'], $this->bill($s['owner'], $p, 12));
        $this->inShop($s['shop'], fn () => $this->assertSame([8, 0, 10], Batch::query()->orderBy('id')->pluck('qty_on_hand')->all()));
        $this->inShop($s['shop'], fn () => $this->assertSame(-26_000, (int) StockMovement::query()->where('type', 'sale')->sum('cost')));
    }

    public function test_selling_before_the_goods_are_entered_is_settled_at_the_real_cost(): void
    {
        $s = $this->shop();
        $p = $this->product($s['owner']);
        $this->buy($s['owner'], $p, 1_000, 5_000);
        $out = $this->sync($s['owner'], $this->bill($s['owner'], $p, 3_000));
        $this->assertSame(['shortfall'], $out[0]['flags']);
        $this->inShop($s['shop'], fn () => $this->assertSame(-2_000, Product::query()->first()->stock_qty));
        $this->buy($s['owner'], $p, 10_000, 60_000);
        $this->inShop($s['shop'], function () {
            $this->assertSame(8_000, Product::query()->first()->stock_qty);
            // 1 kg at 50 and 2 kg at 60, although the bill had guessed 50 for all.
            $this->assertSame(-17_000, (int) StockMovement::query()->whereIn('type', ['sale', 'settle'])->sum('cost'));
            $this->assertSame(48_000, (int) Batch::query()->sum('cost_on_hand'));
        });
        $this->artisan('ledger:verify')->assertSuccessful();
    }

    public function test_void_reverses_every_ledger_and_keeps_the_bill(): void
    {
        $s = $this->shop();
        $p = $this->product($s['owner']);
        $this->buy($s['owner'], $p, 10_000, 60_000);
        $id = $this->sync($s['cashier'], $this->bill($s['cashier'], $p, 1_000, ['customer' => ['uuid' => (string) Str::uuid(), 'name' => 'করিম'], 'payments' => [['method' => 'cash', 'amount' => 1_800], ['method' => 'bkash', 'amount' => 2_000], ['method' => 'due', 'amount' => 3_000]]]))[0]['id'];
        $this->inShop($s['shop'], fn () => $this->assertSame([1_800, 2_000, 3_000], [(int) CashEntry::query()->where('account', 'cash')->sum('amount'), (int) CashEntry::query()->where('account', 'bkash')->sum('amount'), (int) DueEntry::query()->sum('amount')]));
        $this->as($s['manager'])->postJson("/api/v1/sales/$id/void", ['reason' => 'ভুল বিল'])->assertOk()->assertJsonPath('sale.status', 'void');
        $this->as($s['manager'])->postJson("/api/v1/sales/$id/void", ['reason' => 'আবার'])->assertOk();
        $this->inShop($s['shop'], function () {
            $this->assertSame([0, 0, 10_000, 1], [(int) CashEntry::query()->sum('amount'), (int) DueEntry::query()->sum('amount'), Product::query()->first()->stock_qty, Sale::query()->count()]);
            $this->assertSame(60_000, (int) Batch::query()->sum('cost_on_hand'));
        });
        $day = now('Asia/Dhaka')->toDateString();
        $row = $this->as($s['owner'])->getJson("/api/v1/reports/days?from=$day&to=$day")->json('days.0');
        $this->assertSame([0, 0, 0], [$row['sold'], $row['cost'], $row['profit']]);
    }

    public function test_part_return_exchange_and_too_much(): void
    {
        $s = $this->shop();
        $p = $this->product($s['owner'], ['base' => 'pc'], ['name_bn' => 'পিস', 'factor' => 1, 'retail' => 3_300]);
        $this->buy($s['owner'], $p, 10, 20_000);
        $id = $this->sync($s['cashier'], $this->bill($s['cashier'], $p, 3))[0]['id'];
        $item = $this->as($s['cashier'])->getJson("/api/v1/sales/$id")->json('sale.items.0.id');
        $back = fn (int $qty, string $method) => $this->as($s['cashier'])->postJson("/api/v1/sales/$id/return", ['uuid' => (string) Str::uuid(), 'method' => $method, 'items' => [['sale_item_id' => $item, 'qty' => $qty]]]);
        $back(1, 'cash')->assertOk()->assertJsonPath('return.amount', 3_300);
        $swap = $back(1, 'exchange')->assertOk()->json('return');
        $back(2, 'cash')->assertStatus(422)->assertJsonPath('error.code', 'return_too_much');

        $next = $this->bill($s['cashier'], $p, 2, ['payments' => [['method' => 'exchange', 'amount' => 3_300, 'ref' => $swap['uuid']], ['method' => 'cash', 'amount' => 3_300]]]);
        $this->assertSame('stored', $this->sync($s['cashier'], $next)[0]['status']);
        $twice = $this->bill($s['cashier'], $p, 1, ['payments' => [['method' => 'exchange', 'amount' => 3_300, 'ref' => $swap['uuid']]]]);
        $this->assertSame('exchange_invalid', $this->sync($s['cashier'], $twice)[0]['error']['code']);
        $this->inShop($s['shop'], function () {
            $this->assertSame(10 - 3 + 2 - 2, Product::query()->first()->stock_qty);
            $this->assertSame(9_900 - 3_300 + 3_300, (int) CashEntry::query()->sum('amount'));
            $this->assertNotNull(SaleReturn::query()->where('method', 'exchange')->value('used_in_sale_id'));
        });
    }

    public function test_discount_limit_of_a_cashier_and_approval(): void
    {
        $s = $this->shop();
        $p = $this->product($s['owner'], ['base' => 'pc'], ['name_bn' => 'পিস', 'factor' => 1, 'retail' => 10_000]);
        $this->assertSame('stored', $this->sync($s['cashier'], $this->bill($s['cashier'], $p, 1, ['discount' => 500]))[0]['status']);
        $big = $this->bill($s['cashier'], $p, 1, ['discount' => 2_000]);
        $this->assertSame('discount_limit', $this->sync($s['cashier'], $big)[0]['error']['code']);
        // A lower unit price is a discount too, and so is a bill in the name of the owner.
        $this->assertSame('discount_limit', $this->sync($s['cashier'], $this->bill($s['cashier'], $p, 1, line: ['unit_price' => 8_000]))[0]['error']['code']);
        $owner = User::query()->where(['shop_id' => $s['shop']->id, 'role' => 'owner'])->value('id');
        $this->assertSame('discount_limit', $this->sync($s['cashier'], ['seller_id' => $owner] + $big)[0]['error']['code']);
        // The manager sends it from the same device, and only on purpose.
        $device = DB::table('devices')->where('shop_id', $s['shop']->id)->where('code', $this->devices[$s['cashier']]['code'])->value('uuid');
        $login = User::query()->where(['shop_id' => $s['shop']->id, 'role' => 'manager'])->value('phone');
        $manager = $this->login($login, $device);
        $this->assertSame('discount_limit', $this->sync($manager, $big)[0]['error']['code']);
        $this->assertSame('stored', $this->sync($manager, $big + ['approve' => true])[0]['status']);
    }

    public function test_a_price_that_changed_while_the_device_was_offline_is_no_discount(): void
    {
        $s = $this->shop();
        $p = $this->product($s['owner'], ['base' => 'pc'], ['name_bn' => 'পিস', 'factor' => 1, 'retail' => 10_000]);
        $this->travel(40)->days();
        $s['shop']->update(['access_until' => now()->addDays(30)]);
        $this->as($s['owner'])->postJson('/api/v1/products/prices', ['prices' => [['unit_id' => $p['units'][0]['id'], 'retail' => 12_000]]])->assertOk();
        $this->assertSame('stored', $this->sync($s['cashier'], $this->bill($s['cashier'], $p, 1))[0]['status']);
    }

    public function test_an_ended_package_can_read_but_not_write_and_late_bills_still_arrive(): void
    {
        $s = $this->shop();
        $p = $this->product($s['owner']);
        $before = $this->bill($s['cashier'], $p, 1_000);
        $s['shop']->update(['access_until' => now()->addHour()]);
        $this->travel(2)->days();
        $this->assertSame('stored', $this->sync($s['cashier'], $before)[0]['status']);
        $this->assertSame('access_ended', $this->sync($s['cashier'], $this->bill($s['cashier'], $p, 1_000))[0]['error']['code']);
        $this->as($s['owner'])->getJson('/api/v1/catalog')->assertOk();
        $this->as($s['owner'])->postJson('/api/v1/products', [])->assertStatus(402);
    }

    public function test_repacking_audit_and_loss(): void
    {
        $s = $this->shop();
        $sack = $this->product($s['owner']);
        $packet = $this->product($s['owner'], ['base' => 'pc'], ['name_bn' => 'প্যাকেট', 'factor' => 1, 'retail' => 7_000]);
        $this->buy($s['owner'], $sack, 50_000, 300_000);
        $this->as($s['manager'])->postJson('/api/v1/stock/repack', ['uuid' => (string) Str::uuid(), 'from_product_id' => $sack['id'], 'to_product_id' => $packet['id'], 'from_qty' => 25_000, 'to_qty' => 24, 'extra_cost' => 2_400])->assertOk()->assertJsonPath('document.meta.cost', 152_400);
        $this->as($s['manager'])->postJson('/api/v1/stock/shrink', ['uuid' => (string) Str::uuid(), 'product_id' => $sack['id'], 'qty' => 500])->assertOk()->assertJsonPath('document.meta.cost', 3_000);
        $this->as($s['manager'])->postJson('/api/v1/stock/audit', ['uuid' => (string) Str::uuid(), 'items' => [['product_id' => $sack['id'], 'counted' => 24_000], ['product_id' => $packet['id'], 'counted' => 26]]])->assertOk()
            ->assertJsonPath('document.meta.items.0.difference', -500)->assertJsonPath('document.meta.items.0.cost', -3_000)->assertJsonPath('document.meta.items.1.cost', 12_700);
        $this->as($s['manager'])->postJson('/api/v1/stock/damage', ['uuid' => (string) Str::uuid(), 'product_id' => $packet['id'], 'qty' => 99])->assertStatus(422)->assertJsonPath('error.code', 'not_enough_stock');
        $this->artisan('ledger:verify')->assertSuccessful();
        $low = $this->shop('ছোট', 'starter');
        $this->as($low['owner'])->postJson('/api/v1/stock/audit', [])->assertForbidden();
    }

    public function test_ledger_rows_cannot_be_changed(): void
    {
        $s = $this->shop();
        $this->buy($s['owner'], $this->product($s['owner']), 1_000, 5_000);
        foreach (['update stock_movements set qty = 1', 'delete from stock_movements'] as $sql) {
            try {
                DB::transaction(fn () => DB::statement($sql));
                $this->fail('The ledger was changed.');
            } catch (QueryException $e) {
                $this->assertStringContainsString('append-only', $e->getMessage());
            }
        }
    }

    public function test_forgotten_password_goes_by_mail_when_geckox_is_silent(): void
    {
        config(['pos.geckox.secret' => 'shared']);
        Http::fake(['*' => Http::response('', 500)]);
        Mail::fake();
        $s = $this->shop();
        $s['shop']->update(['geckox_user_id' => 7, 'geckox_license' => 'LIC-1']);
        $owner = $s['shop']->users()->where('role', 'owner')->first();
        $owner->update(['email' => 'owner@example.com']);
        $this->postJson('/api/v1/auth/forgot', ['login' => 'owner@example.com'])->assertOk();
        $code = null;
        Mail::assertSent(PlainMail::class, function ($m) use (&$code) {
            preg_match('/\d{6}/', $m->body, $x);
            $code = $x[0];

            return true;
        });
        Http::assertSentCount(2);   // WhatsApp, then SMS
        $this->postJson('/api/v1/auth/reset', ['login' => 'owner@example.com', 'code' => '000000', 'password' => 'new-password'])->assertStatus(422);
        $this->postJson('/api/v1/auth/reset', ['login' => 'owner@example.com', 'code' => $code, 'password' => 'new-password'])->assertOk();
        $this->as($s['owner'])->getJson('/api/v1/me')->assertUnauthorized();
        $this->postJson('/api/v1/auth/forgot', ['login' => 'nobody@example.com'])->assertOk();
    }

    public function test_geckox_sign_in_first_setup_and_licence_changes(): void
    {
        config(['pos.geckox.secret' => 'shared']);
        $account = ['id' => 42, 'name' => 'গনি', 'email' => 'gani@example.com', 'phone' => '01711111111'];
        $access = ['license' => 'LIC-9', 'plan' => 'business', 'trial' => false, 'ends_at' => now()->addMonth()->timestamp, 'grace_until' => now()->addDays(37)->timestamp, 'status' => 'active'];
        $sign = function (string $path, array $data) {
            $body = json_encode($data);
            $t = (string) time();

            return $this->call('POST', $path, [], [], [], ['CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json', 'HTTP_X_GX_TIMESTAMP' => $t, 'HTTP_X_GX_SIGNATURE' => Geckox::signature('shared', 'site-to-tool', $path, $t, $body)], $body);
        };
        $this->postJson('/site/setup', ['user' => $account])->assertUnauthorized();
        $sign('/site/setup', ['user' => $account, 'access' => $access])->assertOk()->assertJson(['ready' => false]);
        $sign('/site/setup/save', ['user' => $account, 'access' => $access, 'answers' => ['company' => 'গনি স্টোর']])->assertOk();
        $sign('/site/setup/save', ['user' => $account, 'access' => $access, 'answers' => ['company' => 'গনি স্টোর']])->assertOk();
        $this->assertSame(1, User::query()->where('geckox_user_id', 42)->count());

        $to = $this->get('/login?as=42')->headers->get('Location');
        parse_str(parse_url($to, PHP_URL_QUERY), $q);
        Http::fake(['*/session' => Http::response(['ok' => true, 'user' => $account, 'access' => $access]), '*/access' => Http::response(['ok' => true, 'access' => ['status' => 'suspended'] + $access])]);
        $back = $this->get('/sso?code=abc&state='.$q['state'])->headers->get('Location');
        $code = Str::afterLast($back, '/');
        $enter = fn () => $this->postJson('/api/v1/auth/handoff', ['code' => $code, 'device' => ['uuid' => (string) Str::uuid(), 'platform' => 'web']]);
        $me = $enter()->assertOk()->assertJsonPath('shop.plan.code', 'business')->assertJsonPath('shop.status', 'active')->json();
        $enter()->assertStatus(422);
        $this->get('/sso?code=abc&state=forged')->assertRedirect();

        $sign('/site/access-changed', ['user' => 42])->assertOk();
        $this->as($me['token'])->getJson('/api/v1/me')->assertOk()->assertJsonPath('shop.status', 'suspended')->assertJsonPath('shop.writable', false);

        $this->postJson('/site/face')->assertUnauthorized();
        $sign('/site/face', [])->assertOk()->assertJsonPath('name', 'মুদি ও জেনারেল স্টোর POS')->assertJsonPath('colours.main', '#14573C')->assertJsonPath('pictures.mail', null);
        $this->postJson('/site/sign-out', ['user' => 42])->assertUnauthorized();
        $sign('/site/sign-out', ['user' => 42])->assertOk();
        $this->app['auth']->forgetGuards();
        $this->as($me['token'])->getJson('/api/v1/me')->assertUnauthorized();
    }

    public function test_administrator_changes_the_own_password(): void
    {
        $token = $this->admin();
        $admin = Admin::query()->sole();
        $other = $admin->createToken('admin')->plainTextToken;
        $admin->update(['password' => 'first-password-1']);
        $this->as($token)->putJson('/api/v1/admin/password', ['now' => 'wrong', 'next' => 'second-password-2'])->assertStatus(422)->assertJsonPath('error.code', 'wrong_password');
        $this->as($token)->putJson('/api/v1/admin/password', ['now' => 'first-password-1', 'next' => 'short'])->assertStatus(422);
        $this->as($token)->putJson('/api/v1/admin/password', ['now' => 'first-password-1', 'next' => 'second-password-2'])->assertOk();
        $this->assertTrue(Hash::check('second-password-2', $admin->fresh()->password));
        $this->assertNull(PersonalAccessToken::findToken($other));
        $this->assertNotNull(PersonalAccessToken::findToken($token));
    }

    public function test_limits_barcodes_and_people(): void
    {
        $s = $this->shop('ছোট', 'starter');
        $this->as($s['owner'])->postJson('/api/v1/staff', ['name' => 'চতুর্থ', 'login' => '01999999999', 'password' => 'secret-pass', 'role' => 'cashier', 'discount_limit_bp' => 0])->assertForbidden()->assertJsonPath('error.code', 'limit_users');
        $this->product($s['owner'], [], ['barcodes' => ['8941100123456']]);
        $this->as($s['owner'])->postJson('/api/v1/products', ['name_bn' => 'অন্য', 'base' => 'g', 'units' => [['name_bn' => 'কেজি', 'factor' => 1000, 'is_default' => true, 'barcodes' => ['8941100123456']]]])->assertStatus(422)->assertJsonPath('error.code', 'barcode_taken');
        $this->as($s['owner'])->postJson('/api/v1/products/ready', ['names' => ['মিনিকেট চাল', 'আলু']])->assertOk()->assertJson(['added' => 2]);
        $this->as($s['owner'])->postJson('/api/v1/products/ready', ['names' => ['মিনিকেট চাল']])->assertOk()->assertJson(['added' => 0]);
        $owner = $s['shop']->users()->where('role', 'owner')->value('id');
        $this->as($s['owner'])->putJson("/api/v1/staff/$owner", ['name' => 'মালিক', 'role' => 'cashier', 'discount_limit_bp' => 0])->assertStatus(422);
        // Shop tokens do not open the administrator's panel, nor the other way round.
        $this->as($s['owner'])->getJson('/api/v1/admin/shops')->assertUnauthorized();
        $this->as($this->admin())->getJson('/api/v1/me')->assertUnauthorized();
    }

    public function test_a_shared_link_can_be_switched_off(): void
    {
        $s = $this->shop();
        $bill = $this->bill($s['owner'], $this->product($s['owner']), 1_000);
        $id = $this->sync($s['owner'], $bill)[0]['id'];
        $this->get('/r/'.$bill['public_token'])->assertOk()->assertSee($bill['memo_no']);
        $this->as($s['owner'])->postJson("/api/v1/sales/$id/link", ['revoked' => true])->assertOk();
        $this->get('/r/'.$bill['public_token'])->assertNotFound();
    }

    public function test_wrong_passwords_are_slowed_down_for_that_person_only(): void
    {
        $this->shop();
        $try = fn (string $login, string $password) => $this->postJson('/api/v1/auth/login', ['login' => $login, 'password' => $password, 'device' => ['uuid' => (string) Str::uuid(), 'platform' => 'web']]);
        foreach (range(1, 8) as $_) {
            $try('01710000001', 'wrong-pass');
        }
        $try('01710000001', 'secret-pass')->assertStatus(429);
        $try('01810000002', 'secret-pass')->assertOk();   // a colleague behind the same internet line
    }
}
