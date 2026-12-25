<?php

namespace Tests\Feature;

use App\Domain\DomainError;
use App\Mail\PlainMail;
use App\Models\Customer;
use App\Models\Product;
use App\Models\Sale;
use App\Models\StockMovement;
use App\Services\Channels;
use App\Services\Geckox;
use App\Services\InternalMessenger;
use App\Services\Look;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Tests\TestCase;

/** The owner's numbered acceptance tests, as far as the server decides them. Numbers follow the brief. */
class AcceptanceTest extends TestCase
{
    public function test_01_a_hundred_taka_of_rice(): void
    {
        $s = $this->shop();
        $rice = $this->product($s['owner']);
        $this->buy($s['owner'], $rice, 50_000, 300_000);
        $out = $this->sync($s['cashier'], $this->bill($s['cashier'], $rice, 1471, line: ['amount' => 10_000]));
        $this->assertSame('stored', $out[0]['status']);
        $sale = $this->as($s['cashier'])->getJson('/api/v1/sales/'.$out[0]['id'])->json('sale');
        $this->assertSame([10_000, 1471], [$sale['total'], $sale['items'][0]['qty']]);

        $wrong = $this->sync($s['cashier'], $this->bill($s['cashier'], $rice, 1300, line: ['amount' => 10_000]));
        $this->assertSame('sums_differ', $wrong[0]['error']['code']);
    }

    public function test_02_free_goods_lower_the_cost(): void
    {
        $s = $this->shop();
        $soap = $this->product($s['owner'], ['base' => 'pc'], ['name_bn' => 'পিস', 'factor' => 1, 'retail' => 6000]);
        $this->buy($s['owner'], $soap, 12, 60_000, ['free_qty' => 1]);
        $batch = $this->as($s['owner'])->getJson("/api/v1/products/{$soap['id']}/batches")->json('batches.0');
        $this->assertSame([13, 60_000], [$batch['qty'], $batch['cost']]);
        $this->assertSame('46.15', number_format($batch['cost'] / $batch['qty'] / 100, 2));

        // Sold one at a time, the parts add up to exactly what was paid.
        for ($i = 0; $i < 13; $i++) {
            $this->assertSame('stored', $this->sync($s['owner'], $this->bill($s['owner'], $soap, 1))[0]['status']);
        }
        $this->inShop($s['shop'], fn () => $this->assertSame(-60_000, (int) StockMovement::query()->where('type', 'sale')->sum('cost')));
    }

    public function test_03_part_of_a_sack(): void
    {
        $s = $this->shop();
        $rice = $this->product($s['owner']);
        $this->buy($s['owner'], $rice, 50_000, 300_000);
        $this->sync($s['cashier'], $this->bill($s['cashier'], $rice, 1500));
        $this->inShop($s['shop'], function () use ($rice) {
            $this->assertSame(48_500, Product::query()->find($rice['id'])->stock_qty);
            $this->assertSame(-9_000, (int) StockMovement::query()->where('type', 'sale')->sum('cost'));
        });
        $day = now('Asia/Dhaka')->toDateString();
        $row = $this->as($s['owner'])->getJson("/api/v1/reports/days?from=$day&to=$day")->json('days.0');
        $this->assertSame([10_200, 9_000, 1_200], [$row['sold'], $row['cost'], $row['profit']]);
    }

    public function test_04_two_devices_offline_forty_bills(): void
    {
        $s = $this->shop();
        $rice = $this->product($s['owner']);
        $this->buy($s['owner'], $rice, 100_000, 600_000);
        $sets = [];
        foreach (['manager', 'cashier'] as $who) {
            for ($i = 0; $i < 20; $i++) {
                $sets[$who][] = $this->bill($s[$who], $rice, 500 + $i);
            }
        }
        $sold = array_sum(array_map(fn ($b) => $b['items'][0]['qty'], array_merge(...array_values($sets))));
        // The answer to the first try is lost, so everything is sent again, partly mixed.
        $this->sync($s['manager'], ...$sets['manager']);
        $this->sync($s['cashier'], ...array_slice($sets['cashier'], 0, 7));
        $again = array_merge($this->sync($s['manager'], ...$sets['manager']), $this->sync($s['cashier'], ...$sets['cashier']));
        $this->assertSame(27, collect($again)->where('status', 'duplicate')->count());
        $this->assertSame(13, collect($again)->where('status', 'stored')->count());
        $this->inShop($s['shop'], function () use ($rice, $sold) {
            $this->assertSame(40, Sale::query()->count());
            $this->assertSame(40, Sale::query()->distinct()->count('memo_no'));
            $this->assertSame(100_000 - $sold, Product::query()->find($rice['id'])->stock_qty);
        });
        $this->artisan('ledger:verify')->assertSuccessful();
    }

    public function test_05_cash_closing(): void
    {
        $s = $this->shop();
        $c = $this->as($s['cashier'])->postJson('/api/v1/cash/open', ['opening' => 200_000])->assertOk();
        $this->travel(1)->minutes();
        $goods = $this->product($s['owner'], ['base' => 'pc'], ['name_bn' => 'পিস', 'factor' => 1, 'retail' => 1_500_000]);
        $this->sync($s['cashier'], $this->bill($s['cashier'], $goods, 1));
        $customer = $this->as($s['cashier'])->postJson('/api/v1/customers', ['uuid' => (string) Str::uuid(), 'name' => 'করিম', 'opening_due' => 500_000])->assertOk()->json('customer');
        $this->as($s['cashier'])->postJson("/api/v1/customers/{$customer['id']}/receive", ['uuid' => (string) Str::uuid(), 'amount' => 300_000, 'method' => 'cash'])->assertOk()->assertJsonPath('customer.due', 200_000);
        $this->as($s['cashier'])->postJson('/api/v1/cash/entries', ['uuid' => (string) Str::uuid(), 'type' => 'expense', 'amount' => 50_000])->assertOk();
        $this->as($s['cashier'])->postJson('/api/v1/cash/entries', ['uuid' => (string) Str::uuid(), 'type' => 'owner_out', 'amount' => 1_000_000])->assertOk()->assertJsonPath('session.expected', 950_000);
        $this->as($s['cashier'])->postJson('/api/v1/cash/close', ['counted' => 930_000])->assertOk()->assertJsonPath('closed.difference', -20_000);
    }

    public function test_06_a_cashier_never_receives_cost_or_profit(): void
    {
        $s = $this->shop();
        $rice = $this->product($s['owner'], ['low_stock' => 90_000]);
        $this->buy($s['owner'], $rice, 50_000, 312_345);
        $id = $this->sync($s['cashier'], $this->bill($s['cashier'], $rice, 1000))[0]['id'];
        $day = now('Asia/Dhaka')->toDateString();
        foreach (['me', 'dashboard', 'catalog', 'sales', "sales/$id", 'cash'] as $path) {
            $body = $this->as($s['cashier'])->getJson("/api/v1/$path")->assertOk()->getContent();
            $this->assertDoesNotMatchRegularExpression('/"[a-z_]*(cost|profit|margin|purchase)[a-z_]*":/', $body, $path);
            $this->assertStringNotContainsString('312345', $body, $path);
        }
        foreach (["products/{$rice['id']}/batches", 'stock/alerts', 'stock/documents', 'purchases', 'suppliers', "reports/days?from=$day&to=$day", 'staff', 'products/ready'] as $path) {
            $this->as($s['cashier'])->getJson("/api/v1/$path")->assertForbidden();
        }
        $this->as($s['cashier'])->postJson('/api/v1/purchases', [])->assertForbidden();
        $this->as($s['cashier'])->postJson("/api/v1/sales/$id/void", ['reason' => 'x'])->assertForbidden();
        // The owner does see it, so the test above looks for the right thing.
        $this->assertStringContainsString('profit', $this->as($s['owner'])->getJson('/api/v1/dashboard')->getContent());
    }

    public function test_07_one_shop_cannot_reach_another(): void
    {
        $a = $this->shop('ক');
        $b = $this->shop('খ');
        $rice = $this->product($a['owner'], ['name_bn' => 'গোপন চাল']);
        $this->buy($a['owner'], $rice, 50_000, 300_000);
        $saleId = $this->sync($a['owner'], $this->bill($a['owner'], $rice, 1000, ['customer' => ['uuid' => (string) Str::uuid(), 'name' => 'গোপন কাস্টমার']]))[0]['id'];
        $customerId = $this->inShop($a['shop'], fn () => Customer::query()->value('id'));
        $userId = $a['shop']->users()->value('id');

        $this->as($b['owner'])->getJson("/api/v1/sales/$saleId")->assertNotFound();
        $this->as($b['owner'])->postJson("/api/v1/sales/$saleId/void", ['reason' => 'x'])->assertNotFound();
        $this->as($b['owner'])->getJson("/api/v1/customers/$customerId")->assertNotFound();
        $this->as($b['owner'])->getJson("/api/v1/products/{$rice['id']}/batches")->assertNotFound();
        $this->as($b['owner'])->putJson("/api/v1/products/{$rice['id']}", ['name_bn' => 'x', 'units' => [['name_bn' => 'কেজি', 'factor' => 1000, 'is_default' => true]]])->assertNotFound();
        $this->as($b['owner'])->putJson("/api/v1/staff/$userId", ['name' => 'x', 'role' => 'owner', 'discount_limit_bp' => 0, 'password' => 'taken-over'])->assertNotFound();
        $this->assertSame('product_not_found', $this->sync($b['owner'], $this->bill($b['owner'], $rice, 1000))[0]['error']['code']);
        foreach (['catalog', 'sales', 'purchases', 'suppliers', 'stock/alerts', 'staff', 'cash'] as $path) {
            $this->assertStringNotContainsString('গোপন', json_encode($this->as($b['owner'])->getJson("/api/v1/$path")->assertOk()->json(), JSON_UNESCAPED_UNICODE));
        }
        // Without a shop the models answer nothing at all.
        $this->expectException(\LogicException::class);
        Product::query()->count();
    }

    public function test_08_new_look_everywhere_but_not_on_the_receipt_of_a_shop(): void
    {
        $s = $this->shop();
        $rice = $this->product($s['owner']);
        $sale = $this->bill($s['owner'], $rice, 1000);
        $this->sync($s['owner'], $sale);
        $this->as($s['owner'])->post('/api/v1/settings/logo', ['file' => UploadedFile::fake()->image('shop.png', 200, 80)])->assertOk();
        $shopLogo = $s['shop']->refresh()->logo;

        $svg = UploadedFile::fake()->createWithContent('logo.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" onload="alert(1)"><script>alert(1)</script><rect width="10" height="10"/></svg>');
        $admin = $this->admin();
        $this->as($admin)->post('/api/v1/admin/branding', ['name_bn' => 'নতুন দোকান', 'name_en' => 'New Shop', 'primary' => '#123456', 'accent' => '#abcdef', 'logo_light' => $svg])->assertOk();
        $now = $this->getJson('/api/v1/branding')->assertOk();
        $now->assertJsonPath('primary', '#123456')->assertJsonPath('name_bn', 'নতুন দোকান');
        $file = file_get_contents(public_path('uploads/'.Str::after($now->json('logo_light'), '/uploads/')));
        $this->assertStringContainsString('<rect', $file);
        $this->assertDoesNotMatchRegularExpression('/script|onload/', $file);
        $this->get('/')->assertSee('#123456')->assertSee('নতুন দোকান');
        $this->assertStringContainsString('#123456', (new PlainMail('x', 'y'))->render());

        $this->assertSame($shopLogo, $s['shop']->refresh()->logo);
        $this->get('/r/'.$sale['public_token'])->assertOk()->assertSee($shopLogo)->assertDontSee($now->json('logo_light'));

        $this->as($admin)->postJson('/api/v1/admin/branding/revert', ['version' => 0])->assertOk();
        $this->getJson('/api/v1/branding')->assertJsonPath('primary', '#14573C');
    }

    public function test_the_whole_look_is_chosen_on_geckox_net(): void
    {
        config(['pos.geckox.secret' => 'shared']);
        $sign = function (string $path, array $data = []) {
            $body = json_encode((object) $data);
            $t = (string) time();

            return $this->call('POST', $path, [], [], [], ['CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json', 'HTTP_X_GX_TIMESTAMP' => $t, 'HTTP_X_GX_SIGNATURE' => Geckox::signature('shared', 'site-to-tool', $path, $t, $body)], $body);
        };
        $png = function (): string {
            ob_start();
            imagepng(imagecreatetruecolor(512, 512));

            return base64_encode((string) ob_get_clean());
        };
        $this->postJson('/site/admin/branding')->assertUnauthorized();
        $this->postJson('/site/admin/branding/save', ['name' => 'x', 'name_en' => 'x'])->assertUnauthorized();
        $sign('/site/admin/branding')->assertOk()->assertJsonCount(8, 'themes')->assertJsonPath('title', null)->assertJsonPath('before', null)->assertJsonPath('font', 'anek');
        $this->getJson('/api/v1/branding')->assertJsonPath('letters', [])->assertJsonPath('logo_dark', asset('brand/logo-dark.svg'));
        foreach (Look::THEMES as $t) {
            Look::check($t['main'], $t['accent']);
        }

        $names = ['name' => 'হাটবাজার', 'name_en' => 'Haatbazar'];
        $this->assertStringContainsString('too light', $sign('/site/admin/branding/save', $names + ['main' => '#FFEE88'])->assertStatus(422)->json('message'));
        $this->assertStringContainsString('too close', $sign('/site/admin/branding/save', $names + ['main' => '#14573C', 'accent' => '#1E6A4A'])->assertStatus(422)->json('message'));
        $sign('/site/admin/branding/save', $names + ['font' => 'comic'])->assertStatus(422);
        $sign('/site/admin/branding/save', $names + ['title' => 'হাটবাজার দোকান', 'title_en' => null, 'main' => '#0f4c5c', 'accent' => '#f2a65a', 'font' => 'baloo', 'font_en' => 'inter', 'pictures' => ['favicon' => $png(), 'app' => $png()]])
            ->assertOk()->assertJsonPath('main', '#0F4C5C')->assertJsonPath('title', 'হাটবাজার দোকান')->assertJsonPath('before.name_en', 'Grocery & General Store POS');

        $now = $this->getJson('/api/v1/branding')->assertJsonPath('title_bn', 'হাটবাজার দোকান')->assertJsonPath('title_en', 'Haatbazar')->assertJsonPath('letters.1.family', 'Baloo Da 2')->json();
        $this->assertStringContainsString('/uploads/', $now['favicon']);
        // The address the Branding page draws its preview from.
        $this->get('/brand-mark/icon-0f4c5c-f2a65a.svg')->assertOk()->assertSee('#0f4c5c', false);
        $logo = $this->get(Str::after($now['logo_dark'], url('')))->assertOk()->assertHeader('Content-Type', 'image/svg+xml')->getContent();
        $this->assertStringContainsString('হাটবাজার', $logo);
        $this->assertStringContainsString('#f2a65a', $logo);
        $this->assertStringNotContainsStringIgnoringCase('#14573C', $logo);
        $this->get('/manifest.webmanifest')->assertJsonPath('name', 'হাটবাজার দোকান')->assertJsonPath('icons.0.src', $now['app'])->assertJsonPath('theme_color', '#0F4C5C');
        $this->get('/')->assertSee('<title>হাটবাজার দোকান</title>', false)->assertSee('Baloo Da 2');
        $sign('/site/face')->assertJsonPath('title_en', 'Haatbazar')->assertJsonPath('pictures.app', $now['app']);

        // The product's own admin changes a colour: titles and typefaces stay, the icon drawn in the old colours goes.
        $this->as($this->admin())->post('/api/v1/admin/branding', $names + ['name_bn' => 'হাটবাজার', 'primary' => '#1F3A6E', 'accent' => '#F5C542'])->assertOk();
        $this->getJson('/api/v1/branding')->assertJsonPath('title_bn', 'হাটবাজার দোকান')->assertJsonPath('letters.0.family', 'Inter')->assertJsonPath('app', null);
        $sign('/site/admin/branding/back')->assertOk()->assertJsonPath('main', '#0F4C5C')->assertJsonPath('pictures.app', $now['app']);
        $sign('/site/admin/branding/back')->assertOk()->assertJsonPath('main', '#1F3A6E');
    }

    public function test_10_share_button_for_all_and_no_sign_of_automatic_channels(): void
    {
        foreach (['starter', 'business', 'enterprise'] as $plan) {
            $s = $this->shop($plan, $plan);
            $this->as($s['cashier'])->getJson('/api/v1/me')->assertJsonPath('share', true);
            $this->as($s['cashier'])->postJson('/api/v1/shared', ['kind' => 'receipt'])->assertOk();
            foreach (['me', 'catalog', 'staff', 'subscription', 'dashboard'] as $path) {
                $this->assertDoesNotMatchRegularExpression('/sms|whatsapp|channel|quota/i', $this->as($s['owner'])->getJson("/api/v1/$path")->assertOk()->getContent(), $path);
            }
            foreach (['sms', 'whatsapp_auto', 'email'] as $channel) {
                $this->assertFalse(app(Channels::class)->allowed($s['shop'], $channel));
            }
            $this->as($s['owner'])->postJson('/api/v1/messages', ['channel' => 'sms', 'to' => '01710000000', 'body' => 'x'])->assertNotFound();
        }
        $this->assertDoesNotMatchRegularExpression('/sms|এসএমএস|অটো/iu', $this->get('/')->getContent());
        // No provider yet, so even the administrator cannot switch one on.
        $this->as($this->admin())->postJson('/api/v1/admin/channels', ['product' => '*', 'channel' => 'sms', 'enabled' => true])->assertStatus(422)->assertJsonPath('error.code', 'channel_not_ready');
    }

    public function test_12_a_shop_message_never_uses_geckox_own_number(): void
    {
        config(['pos.geckox.secret' => 'shared']);
        Http::fake();
        $s = $this->shop();
        $s['shop']->update(['geckox_user_id' => 7, 'geckox_license' => 'LIC-1']);
        $messenger = app(InternalMessenger::class);
        $customer = $this->inShop($s['shop'], fn () => Customer::create(['uuid' => (string) Str::uuid(), 'name' => 'করিম', 'phone' => '8801710000000']));
        foreach ([[$customer, 'support'], [$s['shop']->users()->first(), 'receipt'], [$s['shop']->users()->first(), 'due_reminder']] as [$to, $purpose]) {
            try {
                $messenger->send($to, $purpose, 'x', 'বাকি টাকা দিন');
                $this->fail('It was sent.');
            } catch (DomainError $e) {
                $this->assertSame('internal_channel_only', $e->reason);
            }
        }
        Http::assertNothingSent();
    }
}
