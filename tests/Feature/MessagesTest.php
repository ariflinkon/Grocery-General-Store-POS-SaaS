<?php

namespace Tests\Feature;

use App\Models\Admin;
use App\Models\ChannelMessage;
use App\Models\ChannelProvider;
use App\Models\Customer;
use App\Models\Plan;
use App\Services\AutoMessages;
use App\Services\Texts;
use GuzzleHttp\Client;
use GuzzleHttp\Handler\MockHandler;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Middleware;
use GuzzleHttp\Psr7\Response;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Tests\TestCase;

class MessagesTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(Carbon::parse('2026-12-24 11:00', 'Asia/Dhaka'));
    }

    private function switch(bool $on, string $product = '*', string $channel = 'sms')
    {
        return $this->as($this->admin())->postJson('/api/v1/admin/channels', ['product' => $product, 'channel' => $channel, 'enabled' => $on]);
    }

    /** SMS through the test gateway, only for the top package. */
    private function openSms(int $quota = 100, int $priceK = 35_000): void
    {
        $admin = $this->admin();
        $this->as($admin)->putJson('/api/v1/admin/messaging/sms', ['driver' => 'test', 'config' => [], 'price_k' => $priceK])->assertOk();
        $this->switch(true)->assertStatus(422);   // not before a test message
        $this->as($admin)->postJson('/api/v1/admin/messaging/sms/test', ['to' => '01711111111'])->assertOk();
        $this->switch(true)->assertOk();
        $this->switch(true, config('pos.product_code'))->assertOk();
        $plan = Plan::query()->where('code', 'enterprise')->first();
        $plan->update(['channels' => ['sms' => ['allowed' => true, 'quota' => $quota]] + $plan->channels]);
        Cache::forget('test-gateway');
    }

    private function customer(array $s, int $due = 50_000, string $phone = '01722222222', array $more = []): Customer
    {
        $uuid = (string) Str::uuid();
        $this->as($s['owner'])->postJson('/api/v1/customers', $more + ['uuid' => $uuid, 'name' => 'করিম', 'phone' => $phone, 'opening_due' => $due])->assertOk();

        return $this->inShop($s['shop'], fn () => Customer::query()->where('uuid', $uuid)->firstOrFail());
    }

    private function remind(array $s, Customer $c)
    {
        return $this->as($s['owner'])->postJson('/api/v1/messages', ['uuid' => (string) Str::uuid(), 'channel' => 'sms', 'kind' => 'due', 'customer_id' => $c->id]);
    }

    private function gateway(): array
    {
        return Cache::get('test-gateway', []);
    }

    private function usage(): array
    {
        return $this->as($this->admin())->getJson('/api/v1/admin/messaging/usage?from=2026-12-01&to=2026-12-31')->assertOk()->json();
    }

    public function test_11_sms_for_the_top_package_only_and_off_at_once(): void
    {
        $top = $this->shop('বড় দোকান');
        $low = $this->shop('ছোট দোকান', 'starter');
        $this->openSms();
        [$a, $b] = [$this->customer($top), $this->customer($low)];

        $this->as($top['owner'])->getJson('/api/v1/me')->assertJsonPath('messages', ['sms']);
        $this->remind($top, $a)->assertOk();
        $this->remind($top, $a)->assertOk();
        $this->assertStringNotContainsStringIgnoringCase('sms', $this->as($low['owner'])->getJson('/api/v1/me')->assertJsonMissingPath('messages')->getContent());
        $this->remind($low, $b)->assertNotFound();
        $this->as($low['owner'])->getJson('/api/v1/messages')->assertNotFound();
        $this->as($top['cashier'])->getJson('/api/v1/me')->assertJsonMissingPath('messages');
        $this->as($top['cashier'])->getJson('/api/v1/messages')->assertForbidden();

        app(AutoMessages::class)->work();
        $this->assertCount(2, $this->gateway());
        $this->assertSame('8801722222222', $this->gateway()[0]['to']);
        $this->assertStringContainsString('৳৫০০', $this->gateway()[0]['text']);
        $parts = Texts::smsParts($this->gateway()[0]['text']);
        $this->assertGreaterThan(1, $parts);
        $rows = $this->usage()['rows'];
        $this->assertCount(1, $rows);
        $this->assertSame(['বড় দোকান', 'sms', 2, 2 * $parts, 0, 2 * $parts * 35_000], [$rows[0]['shop'], $rows[0]['channel'], $rows[0]['sent'], $rows[0]['parts'], $rows[0]['failed'], $rows[0]['cost_k']]);
        $this->assertSame(2 * $parts * 35, $this->usage()['month_cost']);
        $this->as($top['owner'])->getJson('/api/v1/messages')->assertJsonPath('channels.0.used', 2 * $parts);

        // One waits when the switch goes off: it never leaves, also not when the switch is on again.
        $this->remind($top, $a)->assertOk();
        $this->switch(false, config('pos.product_code'))->assertOk();
        $this->remind($top, $a)->assertNotFound();
        $this->as($top['owner'])->getJson('/api/v1/me')->assertJsonMissingPath('messages');
        app(AutoMessages::class)->work();
        $this->switch(true, config('pos.product_code'))->assertOk();
        app(AutoMessages::class)->work();
        $this->assertCount(2, $this->gateway());
    }

    public function test_nothing_is_kept_while_the_channel_is_off(): void
    {
        $s = $this->shop();
        $this->openSms();
        $c = $this->customer($s);
        $this->as($s['owner'])->putJson('/api/v1/messages/rules', ['rules' => [['kind' => 'receipt', 'channel' => 'sms', 'hour' => 10, 'day' => 1, 'every' => 7]]])->assertOk();
        $this->switch(false)->assertOk();
        $p = $this->product($s['owner']);
        $this->assertSame('stored', $this->sync($s['cashier'], $this->bill($s['cashier'], $p, 1000, ['customer' => ['uuid' => $c->uuid]]))[0]['status']);
        $this->assertSame(0, ChannelMessage::query()->withoutGlobalScopes()->count());
        $this->switch(true)->assertOk();
        $bill = $this->bill($s['cashier'], $p, 1000, ['customer' => ['uuid' => $c->uuid]]);
        $this->sync($s['cashier'], $bill, $bill);
        $this->sync($s['cashier'], $bill);
        app(AutoMessages::class)->work();
        $this->assertCount(1, $this->gateway());
        $this->assertStringContainsString($bill['public_token'], $this->gateway()[0]['text']);
    }

    public function test_the_quota_stops_messages_but_not_sales(): void
    {
        $s = $this->shop();
        $this->openSms(quota: 4);
        $c = $this->customer($s);
        $this->remind($s, $c)->assertOk();
        $this->remind($s, $c)->assertStatus(422)->assertJsonPath('error.code', 'quota_over');
        $this->as($s['owner'])->putJson('/api/v1/messages/rules', ['rules' => [['kind' => 'receipt', 'channel' => 'sms', 'hour' => 10, 'day' => 1, 'every' => 7]]])->assertOk();
        $this->assertSame('stored', $this->sync($s['cashier'], $this->bill($s['cashier'], $this->product($s['owner']), 1000, ['customer' => ['uuid' => $c->uuid]]))[0]['status']);
        app(AutoMessages::class)->work();
        $this->assertCount(1, $this->gateway());
    }

    public function test_reminders_by_rule_keep_to_the_day_and_to_who_wants_them(): void
    {
        $s = $this->shop();
        $this->openSms();
        $c = $this->customer($s, more: ['due_date' => '2026-12-20']);
        $no = $this->customer($s, phone: '01733333333', more: ['due_date' => '2026-12-20']);
        $token = $this->as($s['owner'])->postJson("/api/v1/customers/$no->id/link", ['on' => true])->json('link');
        $this->get($token)->assertSee('মেসেজ চাই না');
        $this->post("$token/messages", ['want' => 0])->assertRedirect();
        $this->as($s['owner'])->putJson('/api/v1/messages/rules', ['rules' => [['kind' => 'due', 'channel' => 'sms', 'hour' => 11, 'day' => 1, 'every' => 7]]])->assertOk();
        Artisan::call('pos:plan-messages');
        Artisan::call('pos:plan-messages');
        app(AutoMessages::class)->work();
        $this->assertSame(['8801722222222'], array_column($this->gateway(), 'to'));
        $this->travel(1)->days();
        Artisan::call('pos:plan-messages');
        $this->assertSame(1, $this->inShop($s['shop'], fn () => ChannelMessage::query()->count()));
        $this->travelTo(Carbon::parse('2026-12-31 11:00', 'Asia/Dhaka'));
        Artisan::call('pos:plan-messages');
        $this->assertSame(2, $this->inShop($s['shop'], fn () => ChannelMessage::query()->count()));

        // Pressed at 10 in the evening: it goes at 9 in the morning.
        $this->travelTo(Carbon::parse('2026-12-31 22:00', 'Asia/Dhaka'));
        app(AutoMessages::class)->work();
        $this->remind($s, $c)->assertOk();
        $before = count($this->gateway());
        app(AutoMessages::class)->work();
        $this->assertCount($before, $this->gateway());
        $this->travelTo(Carbon::parse('2027-01-01 09:01', 'Asia/Dhaka'));
        app(AutoMessages::class)->work();
        $this->assertCount($before + 1, $this->gateway());
    }

    public function test_a_failing_number_is_tried_three_times(): void
    {
        $s = $this->shop();
        $this->openSms();
        $this->remind($s, $this->customer($s, phone: '01711110000'))->assertOk();
        for ($i = 0; $i < 6; $i++) {
            app(AutoMessages::class)->work();
            $this->travel(30)->minutes();
        }
        $m = $this->inShop($s['shop'], fn () => ChannelMessage::query()->first());
        $this->assertSame(['failed', 3], [$m->state, $m->attempts]);
        $this->assertSame([0, 1, 0], [$this->usage()['rows'][0]['sent'], $this->usage()['rows'][0]['failed'], $this->usage()['month_cost']]);
        $this->as($s['owner'])->getJson('/api/v1/messages')->assertJsonPath('channels.0.used', 0);
    }

    public function test_the_cost_limit_tells_the_administrator_once(): void
    {
        Mail::fake();
        $s = $this->shop();
        $this->openSms();
        $this->as($this->admin())->putJson('/api/v1/admin/messaging/limit', ['limit' => 100])->assertOk();
        $this->remind($s, $this->customer($s))->assertOk();
        app(AutoMessages::class)->work();
        app(AutoMessages::class)->work();
        Mail::assertSentCount(Admin::query()->count());
    }

    public function test_real_providers_speak_their_language(): void
    {
        $admin = $this->admin();
        $wa = ['version' => 'v23.0', 'phone_number_id' => '1234567', 'token' => 'secret-token', 'language' => 'bn', 'template_due' => 'due_reminder'];
        $this->as($admin)->putJson('/api/v1/admin/messaging/whatsapp_auto', ['driver' => 'whatsapp_cloud', 'config' => $wa, 'price_k' => 0])->assertOk()->assertDontSee('secret-token');
        $sms = ['url' => 'https://sms.example.com/api', 'method' => 'POST', 'to_field' => 'number', 'text_field' => 'message', 'extra' => "api_key=abc\nsenderid=8809", 'success' => 'success'];
        $this->as($admin)->putJson('/api/v1/admin/messaging/sms', ['driver' => 'http_sms', 'config' => $sms, 'price_k' => 35_000])->assertOk()->assertDontSee('api_key');
        $this->assertStringNotContainsString('api_key', ChannelProvider::query()->where('channel', 'sms')->first()->getRawOriginal('config'));
        Http::fake(['graph.facebook.com/*' => Http::response(['messages' => [['id' => 'wamid.1']]]), 'sms.example.com/*' => Http::sequence()->push('invalid key')->push('{"status":"success"}')]);
        $this->as($admin)->postJson('/api/v1/admin/messaging/whatsapp_auto/test', ['to' => '01711111111'])->assertOk();
        Http::assertSent(fn ($r) => $r->url() === 'https://graph.facebook.com/v23.0/1234567/messages' && $r['to'] === '8801711111111' && $r['template']['name'] === 'due_reminder' && count($r['template']['components'][0]['parameters']) === 4 && $r->hasHeader('Authorization', 'Bearer secret-token'));
        $this->as($admin)->postJson('/api/v1/admin/messaging/sms/test', ['to' => '01711111111'])->assertStatus(422)->assertJsonPath('error.code', 'test_failed');
        $this->as($admin)->postJson('/api/v1/admin/messaging/sms/test', ['to' => '01711111111'])->assertOk();
        Http::assertSent(fn ($r) => $r->url() === 'https://sms.example.com/api' && $r['number'] === '8801711111111' && $r['api_key'] === 'abc');
        // Leaving the secret empty keeps it, and nothing changed means still tested. Another address must be tested again.
        $this->as($admin)->putJson('/api/v1/admin/messaging/sms', ['driver' => 'http_sms', 'config' => ['extra' => ''] + $sms, 'price_k' => 40_000])->assertOk();
        $this->assertNotNull(ChannelProvider::query()->where('channel', 'sms')->value('tested_at'));
        $this->as($admin)->putJson('/api/v1/admin/messaging/sms', ['driver' => 'http_sms', 'config' => ['url' => 'https://other.example.com/x', 'extra' => ''] + $sms, 'price_k' => 40_000])->assertOk();
        $this->assertNull(ChannelProvider::query()->where('channel', 'sms')->value('tested_at'));
        // GeckoX's own server is no provider.
        $this->as($admin)->putJson('/api/v1/admin/messaging/sms', ['driver' => 'http_sms', 'config' => ['url' => 'https://geckox.net/api/tools/x/messages'] + $sms, 'price_k' => 0])->assertForbidden()->assertJsonPath('error.code', 'internal_channel_only');
    }

    public function test_sms_parts(): void
    {
        $this->assertSame([1, 2, 1, 2, 1, 2], array_map(Texts::smsParts(...), [str_repeat('a', 160), str_repeat('a', 161), str_repeat('ক', 70), str_repeat('ক', 71), str_repeat('€', 80), str_repeat('€', 81)]));
        $this->assertSame(3, Texts::smsParts(str_repeat('ক', 135)));
    }

    public function test_ai_is_hidden_until_it_is_switched_on(): void
    {
        $s = $this->shop();
        $p = $this->product($s['owner']);
        $this->assertStringNotContainsString('"ai"', $this->as($s['owner'])->getJson('/api/v1/me')->getContent());
        $this->as($s['owner'])->postJson('/api/v1/ai/ask', ['question' => 'আজ লাভ কত?'])->assertNotFound();
        $this->as($this->admin())->putJson('/api/v1/admin/services/ai', ['on' => true, 'daily' => 2])->assertStatus(422);
        $this->as($this->admin())->putJson('/api/v1/admin/services/ai', ['on' => true, 'key' => 'sk-test', 'daily' => 2])->assertOk()->assertDontSee('sk-test');

        $sent = [];
        $reply = fn (string $text) => new Response(200, ['Content-Type' => 'application/json'], json_encode(['id' => 'msg_1', 'type' => 'message', 'role' => 'assistant', 'model' => 'claude-opus-5-6', 'content' => [['type' => 'text', 'text' => $text]], 'stop_reason' => 'end_turn', 'stop_sequence' => null, 'usage' => ['input_tokens' => 10, 'output_tokens' => 5]]));
        $stack = HandlerStack::create(new MockHandler([$reply('আজ লাভ ৳০।'), $reply(json_encode(['supplier' => 'আড়ত', 'invoice_no' => null, 'items' => [
            ['written' => 'চাল', 'product_id' => $p['id'], 'unit_id' => $p['units'][0]['id'], 'quantity_thousandths' => 50_000, 'line_total_paisa' => 300_000],
            ['written' => 'ডাল', 'product_id' => 999_999, 'unit_id' => $p['units'][0]['id'], 'quantity_thousandths' => null, 'line_total_paisa' => -5]]]))]));
        $stack->push(Middleware::history($sent));
        $this->app->instance('ai.http', new Client(['handler' => $stack]));

        $this->as($s['owner'])->getJson('/api/v1/me')->assertJsonPath('ai', true);
        $this->as($s['cashier'])->getJson('/api/v1/me')->assertJsonMissingPath('ai');
        $this->as($s['cashier'])->postJson('/api/v1/ai/ask', ['question' => 'আজ লাভ কত?'])->assertForbidden();
        $this->as($s['owner'])->postJson('/api/v1/ai/ask', ['question' => 'আজ লাভ কত?'])->assertOk()->assertJsonPath('answer', 'আজ লাভ ৳০।');
        $this->as($s['owner'])->post('/api/v1/ai/paper', ['photo' => UploadedFile::fake()->image('chalan.jpg', 300, 400)], ['Accept' => 'application/json'])->assertOk()
            ->assertJsonPath('paper.items.0', ['written' => 'চাল', 'product_id' => $p['id'], 'unit_id' => $p['units'][0]['id'], 'qty_k' => 50_000, 'cost' => 300_000])
            ->assertJsonPath('paper.items.1', ['written' => 'ডাল', 'product_id' => null, 'unit_id' => null, 'qty_k' => null, 'cost' => null]);
        $body = json_decode((string) $sent[1]['request']->getBody(), true);
        $this->assertSame(['claude-opus-5-6', 'image/jpeg', 'json_schema'], [$body['model'], $body['messages'][0]['content'][0]['source']['media_type'], $body['output_config']['format']['type']]);
        $this->as($s['owner'])->postJson('/api/v1/ai/ask', ['question' => 'আজ লাভ কত?'])->assertStatus(429);
        $this->as($this->admin())->putJson('/api/v1/admin/services/ai', ['on' => false, 'daily' => 2])->assertOk();
        $this->as($s['owner'])->postJson('/api/v1/ai/ask', ['question' => 'আজ লাভ কত?'])->assertNotFound();
    }

    public function test_the_owner_can_take_the_data_along(): void
    {
        $s = $this->shop();
        $other = $this->shop('অন্য দোকান');
        $p = $this->product($s['owner']);
        $this->buy($s['owner'], $p, 10_000, 50_000);
        $this->sync($s['cashier'], $this->bill($s['cashier'], $p, 1500, ['customer' => ['uuid' => $this->customer($s)->uuid]]));
        foreach (['products' => 1, 'customers' => 1, 'sales' => 1, 'sale_items' => 1, 'payments' => 1, 'dues' => 1, 'suppliers' => 1, 'cash' => 1, 'stock' => 2] as $kind => $n) {
            $this->assertCount($n, $this->as($s['owner'])->getJson("/api/v1/export/$kind")->assertOk()->json('rows'), $kind);
            $this->assertCount(0, $this->as($other['owner'])->getJson("/api/v1/export/$kind")->json('rows'), $kind);
        }
        $this->as($s['manager'])->getJson('/api/v1/export/sales')->assertForbidden();
    }
}
