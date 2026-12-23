<?php

namespace Tests\Feature;

use App\Models\Batch;
use App\Models\CashEntry;
use App\Models\Cheque;
use App\Models\Customer;
use App\Models\DueEntry;
use App\Models\Purchase;
use App\Models\SupplierClaim;
use App\Models\SupplierEntry;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;

class DuesAndSuppliersTest extends TestCase
{
    private function customer(string $token, array $over = []): array
    {
        return $this->as($token)->postJson('/api/v1/customers', $over + ['uuid' => (string) Str::uuid(), 'name' => 'জামাল'])->assertOk()->json('customer');
    }

    /** One bill kept wholly as due. */
    private function owe(string $token, array $product, array $customer, int $qty, array $over = []): array
    {
        $bill = $this->bill($token, $product, $qty, $over + ['customer' => ['uuid' => $customer['uuid']]]);
        $bill['payments'] = [['method' => 'due', 'amount' => $bill['total']]];

        return $this->sync($token, $bill)[0];
    }

    public function test_a_credit_limit_holds_for_the_cashier_and_a_manager_may_go_over_it(): void
    {
        $s = $this->shop();
        $p = $this->product($s['owner']);
        $c = $this->customer($s['owner'], ['credit_limit' => 10_000, 'opening_due' => 5_000]);
        $this->assertSame('credit_limit', $this->owe($s['cashier'], $p, $c, 1_000)['error']['code']);
        $this->assertSame('stored', $this->owe($s['cashier'], $p, $c, 500)['status']);
        $this->assertSame('stored', $this->owe($s['manager'], $p, $c, 1_000)['status']);
        // A cashier cannot raise the limit.
        $this->customer($s['cashier'], ['uuid' => $c['uuid'], 'credit_limit' => 99_999_999]);
        $this->inShop($s['shop'], fn () => $this->assertSame(10_000, Customer::query()->first()->credit_limit));
    }

    public function test_a_payment_clears_the_oldest_due_first_and_the_rest_is_shown_by_age(): void
    {
        $s = $this->shop();
        $c = $this->customer($s['owner']);
        $this->inShop($s['shop'], function () use ($c, $s) {
            foreach ([[40, 10_000], [20, 20_000], [10, 30_000], [2, 40_000]] as [$days, $amount]) {
                DueEntry::create(['customer_id' => $c['id'], 'type' => 'opening', 'amount' => $amount, 'user_id' => $s['shop']->users()->first()->id, 'occurred_at' => now()->subDays($days)]);
            }
        });
        $this->as($s['cashier'])->postJson("/api/v1/customers/{$c['id']}/receive", ['uuid' => (string) Str::uuid(), 'amount' => 15_000, 'method' => 'cash'])->assertOk()->assertJsonPath('customer.due', 85_000);
        $row = $this->getJson('/api/v1/customers/ages')->assertOk()->json('customers.0');
        $this->assertSame([40_000, 30_000, 15_000, 0], $row['ages']);
        $this->assertSame(85_000, $row['due']);
    }

    public function test_monthly_bill_has_every_item_and_the_link_ends_when_taken_back(): void
    {
        $s = $this->shop();
        $p = $this->product($s['owner'], ['name_bn' => 'মিনিকেট চাল']);
        $c = $this->customer($s['owner'], ['name' => 'সালমা আপা']);
        $this->owe($s['cashier'], $p, $c, 2_000);
        $this->as($s['owner'])->postJson("/api/v1/customers/{$c['id']}/receive", ['uuid' => (string) Str::uuid(), 'amount' => 3_600, 'method' => 'bkash'])->assertOk();
        $bill = $this->getJson("/api/v1/customers/{$c['id']}/statement?month=".now('Asia/Dhaka')->format('Y-m'))->assertOk()->json('statement');
        $this->assertSame([0, 13_600, 3_600, 10_000], [$bill['opening'], $bill['taken'], $bill['paid'], $bill['closing']]);
        $this->assertSame('মিনিকেট চাল', $bill['entries'][0]['items'][0]['name_bn']);

        $link = $this->postJson("/api/v1/customers/{$c['id']}/link", ['on' => true])->assertOk()->json('link');
        $this->get($link)->assertOk()->assertSee('সালমা আপা')->assertSee('মিনিকেট চাল')->assertSee('৳১০০')->assertHeader('X-Robots-Tag', 'noindex');
        $this->as($s['owner'])->postJson("/api/v1/customers/{$c['id']}/link", ['on' => false])->assertJsonPath('link', null);
        $this->get($link)->assertNotFound();
        $this->assertNotSame($link, $this->as($s['owner'])->postJson("/api/v1/customers/{$c['id']}/link", ['on' => true])->json('link'));
    }

    public function test_the_old_book_comes_in_once_however_often_it_is_sent(): void
    {
        $s = $this->shop();
        $rows = array_map(fn ($n) => ['uuid' => (string) Str::uuid(), 'name' => "ক্রেতা $n", 'phone' => null, 'opening_due' => $n * 100], range(1, 30));
        $this->as($s['owner'])->postJson('/api/v1/customers/import', ['rows' => $rows])->assertOk()->assertJson(['added' => 30]);
        $this->postJson('/api/v1/customers/import', ['rows' => $rows])->assertOk()->assertJson(['added' => 0]);
        $this->inShop($s['shop'], fn () => $this->assertSame(46_500, (int) DueEntry::query()->sum('amount')));
        $this->as($s['cashier'])->postJson('/api/v1/customers/import', ['rows' => $rows])->assertForbidden();
    }

    public function test_halkhata_counts_only_what_came_in_for_it(): void
    {
        $s = $this->shop();
        $a = $this->customer($s['owner'], ['opening_due' => 50_000]);
        $this->customer($s['owner'], ['name' => 'শোধ করা']);
        $h = $this->as($s['owner'])->postJson('/api/v1/halkhatas', ['uuid' => (string) Str::uuid(), 'title' => 'হালখাতা ১৪৩৪', 'held_on' => '2027-04-15'])->assertOk()->json('halkhata');
        $this->assertSame([1, 50_000, 0], [$h['people'], $h['due_then'], $h['collected']]);
        $pay = fn (int $amount, array $more = []) => $this->as($s['cashier'])->postJson("/api/v1/customers/{$a['id']}/receive", $more + ['uuid' => (string) Str::uuid(), 'amount' => $amount, 'method' => 'cash'])->assertOk();
        $pay(5_000);
        $pay(20_000, ['halkhata_id' => $h['id']]);
        $now = $this->getJson("/api/v1/halkhatas/{$h['id']}")->json('halkhata');
        $this->assertSame([20_000, 25_000, 20_000], [$now['collected'], $now['guests'][0]['due'], $now['guests'][0]['paid']]);
    }

    public function test_expired_goods_go_back_and_only_the_part_not_made_good_is_a_loss(): void
    {
        $s = $this->shop();
        $p = $this->product($s['owner'], ['base' => 'pc'], ['name_bn' => 'পিস', 'factor' => 1, 'retail' => 5_000]);
        $this->buy($s['owner'], $p, 10, 30_000, ['expiry' => now()->subDay()->toDateString()]);
        [$batch, $supplier] = $this->inShop($s['shop'], fn () => [Batch::query()->first()->id, Purchase::query()->first()->supplier_id]);
        $claim = ['uuid' => (string) Str::uuid(), 'supplier_id' => $supplier, 'reason' => 'expired', 'items' => [['batch_id' => $batch, 'qty' => 4]]];
        $id = $this->as($s['owner'])->postJson('/api/v1/claims', $claim)->assertOk()->assertJsonPath('claims.0.cost', 12_000)->json('claims.0.id');
        $this->postJson('/api/v1/claims', $claim)->assertOk()->assertJsonCount(1, 'claims');
        $this->postJson("/api/v1/claims/$id", ['by' => 'credit', 'amount' => 9_000])->assertOk();
        $this->postJson("/api/v1/claims/$id", ['by' => 'credit', 'amount' => 9_000])->assertOk();
        $this->inShop($s['shop'], fn () => $this->assertSame([6, 21_000], [Batch::query()->first()->qty_on_hand, (int) SupplierEntry::query()->sum('amount')]));
        $day = now('Asia/Dhaka')->toDateString();
        $this->assertSame([3_000, -3_000], [$this->getJson("/api/v1/reports/days?from=$day&to=$day")->json('days.0.lost'), $this->getJson("/api/v1/reports/days?from=$day&to=$day")->json('days.0.profit')]);

        // Fresh goods instead: nothing is lost.
        $id = $this->postJson('/api/v1/claims', ['uuid' => (string) Str::uuid()] + $claim)->assertOk()->json('claims.0.id');
        $this->postJson("/api/v1/claims/$id", ['by' => 'goods'])->assertOk();
        $this->inShop($s['shop'], function () {
            $this->assertSame([6, 18_000], [(int) Batch::query()->sum('qty_on_hand'), (int) Batch::query()->sum('cost_on_hand')]);
            $this->assertSame(0, SupplierClaim::query()->whereNull('settled_at')->count());
        });
        $this->artisan('ledger:verify')->assertSuccessful();
    }

    public function test_what_runs_low_is_ordered_from_the_last_supplier_and_the_delivery_closes_the_order(): void
    {
        $s = $this->shop();
        $p = $this->product($s['owner'], ['low_stock' => 5_000]);
        $this->buy($s['owner'], $p, 4_000, 20_000);
        $row = $this->as($s['owner'])->getJson('/api/v1/orders')->assertOk()->json('suggested.0');
        $this->assertSame([$p['id'], 4_000], [$row['product_id'], $row['qty']]);
        $order = $this->postJson('/api/v1/orders', ['uuid' => (string) Str::uuid(), 'supplier_id' => $row['supplier_id'], 'items' => [['product_id' => $p['id'], 'unit_id' => $row['unit_id'], 'qty' => 4_000]]])->assertOk()->json('orders.0.id');
        $this->postJson('/api/v1/purchases', ['uuid' => (string) Str::uuid(), 'order_id' => $order, 'paid' => 0, 'paid_from' => 'cash', 'supplier' => ['id' => $row['supplier_id']], 'items' => [['product_id' => $p['id'], 'unit_id' => $row['unit_id'], 'qty' => 4_000, 'cost' => 20_000]]])->assertOk();
        $this->getJson('/api/v1/orders')->assertJsonPath('orders.0.status', 'received');
    }

    public function test_a_cheque_changes_the_due_only_when_the_bank_has_paid(): void
    {
        $s = $this->shop();
        $c = $this->customer($s['owner'], ['opening_due' => 90_000]);
        $cheque = fn (int $amount) => $this->as($s['owner'])->postJson('/api/v1/cheques', ['uuid' => (string) Str::uuid(), 'customer_id' => $c['id'], 'bank' => 'সোনালী', 'number' => (string) $amount, 'amount' => $amount, 'due_on' => '2027-01-10'])->assertOk();
        $cheque(40_000);
        $cheque(10_000);
        $due = fn () => $this->as($s['owner'])->getJson("/api/v1/customers/{$c['id']}")->json('customer.due');
        $this->assertSame(90_000, $due());
        [$good, $bad] = $this->inShop($s['shop'], fn () => Cheque::query()->orderBy('id')->pluck('id')->all());
        $this->postJson("/api/v1/cheques/$good", ['status' => 'cleared'])->assertOk();
        $this->postJson("/api/v1/cheques/$good", ['status' => 'cleared'])->assertOk();
        $this->postJson("/api/v1/cheques/$bad", ['status' => 'bounced'])->assertOk();
        $this->assertSame(50_000, $due());
        $this->getJson('/api/v1/cash')->assertJsonPath('accounts.bank', 40_000);
        $this->as($s['cashier'])->getJson('/api/v1/cheques')->assertForbidden();
    }

    public function test_money_moves_between_accounts_and_the_fee_is_a_cost(): void
    {
        $s = $this->shop();
        $this->as($s['owner'])->postJson('/api/v1/cash/open', ['opening' => 100_000])->assertOk();
        $this->postJson('/api/v1/cash/adjust', ['uuid' => (string) Str::uuid(), 'account' => 'bkash', 'balance' => 500_000])->assertOk()->assertJsonPath('accounts.bkash', 500_000);
        $move = ['uuid' => (string) Str::uuid(), 'from' => 'bkash', 'to' => 'cash', 'amount' => 200_000, 'fee' => 3_700];
        $this->postJson('/api/v1/cash/transfer', $move)->assertOk();
        $this->postJson('/api/v1/cash/transfer', $move)->assertOk()->assertJsonPath('accounts.bkash', 296_300)->assertJsonPath('session.expected', 300_000);
        $day = now('Asia/Dhaka')->toDateString();
        $this->assertSame(3_700, $this->getJson("/api/v1/reports/days?from=$day&to=$day")->json('days.0.expense'));
        $answer = $this->as($s['cashier'])->getJson('/api/v1/cash')->assertOk();
        $this->assertNull($answer->json('accounts'));
        $this->postJson('/api/v1/cash/transfer', ['uuid' => (string) Str::uuid()] + $move)->assertForbidden();
        $this->postJson('/api/v1/cash/entries', ['uuid' => (string) Str::uuid(), 'type' => 'expense', 'account' => 'bkash', 'amount' => 100])->assertForbidden();
    }

    public function test_deposits_on_empties_come_back_in_full_and_never_more(): void
    {
        $s = $this->shop();
        $c = $this->customer($s['owner']);
        $item = $this->postJson('/api/v1/deposits/items', ['name' => 'এলপিজি ১২ কেজি', 'value' => 100_000])->assertOk()->json('items.0.id');
        $move = fn (int $qty, int $amount) => $this->as($s['cashier'])->postJson('/api/v1/deposits', ['uuid' => (string) Str::uuid(), 'item_id' => $item, 'customer_id' => $c['id'], 'qty' => $qty, 'amount' => $amount]);
        $move(2, 200_000)->assertOk()->assertJsonPath('held.0.qty', 2);
        $move(-3, -300_000)->assertUnprocessable();
        $move(-1, -100_000)->assertOk()->assertJsonPath('held.0.amount', 100_000);
        $this->inShop($s['shop'], fn () => $this->assertSame(100_000, (int) CashEntry::query()->where('type', 'deposit')->sum('amount')));
    }

    public function test_a_locked_period_takes_no_bill_and_no_cancelling(): void
    {
        $s = $this->shop();
        $p = $this->product($s['owner']);
        $old = now('Asia/Dhaka')->subDays(3);
        $id = $this->sync($s['cashier'], $this->bill($s['cashier'], $p, 1_000, ['sold_at' => $old->toIso8601String()]))[0]['id'];
        $this->as($s['manager'])->putJson('/api/v1/settings/lock', ['until' => $old->toDateString()])->assertForbidden();
        $this->as($s['owner'])->putJson('/api/v1/settings/lock', ['until' => now('Asia/Dhaka')->toDateString()])->assertUnprocessable();
        $this->putJson('/api/v1/settings/lock', ['until' => $old->toDateString()])->assertOk()->assertJsonPath('shop.locked_until', $old->toDateString());
        $this->postJson("/api/v1/sales/$id/void", ['reason' => 'ভুল'])->assertStatus(423);
        $this->assertSame('period_locked', $this->sync($s['cashier'], $this->bill($s['cashier'], $p, 1_000, ['sold_at' => $old->toIso8601String()]))[0]['error']['code']);
        $this->assertSame('stored', $this->sync($s['cashier'], $this->bill($s['cashier'], $p, 1_000))[0]['status']);
        $this->as($s['owner'])->putJson('/api/v1/settings/lock', ['until' => null])->assertOk();
        $this->postJson("/api/v1/sales/$id/void", ['reason' => 'ভুল'])->assertOk();
    }

    public function test_the_photo_of_a_purchase_is_only_for_those_who_may_see_cost(): void
    {
        Storage::fake('local');
        $s = $this->shop();
        $other = $this->shop('অন্য দোকান');
        $this->buy($s['owner'], $this->product($s['owner']), 1_000, 5_000);
        $id = $this->inShop($s['shop'], fn () => Purchase::query()->first()->id);
        $photo = $this->as($s['owner'])->post("/api/v1/purchases/$id/photos", ['file' => UploadedFile::fake()->image('chalan.jpg', 2400, 3000)], ['Accept' => 'application/json'])->assertOk()->json('photos.0');
        $this->get("/api/v1/purchases/$id/photos/$photo")->assertOk()->assertHeader('Content-Type', 'image/jpeg');
        $this->as($s['cashier'])->getJson("/api/v1/purchases/$id/photos/$photo")->assertForbidden();
        $this->as($other['owner'])->getJson("/api/v1/purchases/$id/photos/$photo")->assertNotFound();
    }

    public function test_another_shop_reaches_none_of_it(): void
    {
        $s = $this->shop();
        $other = $this->shop('অন্য দোকান');
        $c = $this->customer($s['owner'], ['opening_due' => 1_000]);
        $p = $this->product($s['owner']);
        $this->buy($s['owner'], $p, 1_000, 5_000);
        [$supplier, $batch] = $this->inShop($s['shop'], fn () => [Purchase::query()->first()->supplier_id, Batch::query()->first()->id]);
        $h = $this->as($s['owner'])->postJson('/api/v1/halkhatas', ['uuid' => (string) Str::uuid(), 'title' => 'হ', 'held_on' => '2027-04-15'])->json('halkhata.id');
        $item = $this->postJson('/api/v1/deposits/items', ['name' => 'ক্রেট', 'value' => 100])->json('items.0.id');
        $this->as($other['owner']);
        $u = fn () => (string) Str::uuid();
        $this->getJson("/api/v1/customers/{$c['id']}/statement?month=2026-12")->assertNotFound();
        $this->postJson("/api/v1/customers/{$c['id']}/link", ['on' => true])->assertNotFound();
        $this->postJson("/api/v1/customers/{$c['id']}/receive", ['uuid' => $u(), 'amount' => 1, 'method' => 'cash'])->assertNotFound();
        $this->getJson("/api/v1/halkhatas/$h")->assertNotFound();
        $this->getJson("/api/v1/suppliers/$supplier")->assertNotFound();
        $this->postJson("/api/v1/suppliers/$supplier/pay", ['uuid' => $u(), 'amount' => 1, 'method' => 'cash'])->assertNotFound();
        $this->postJson('/api/v1/claims', ['uuid' => $u(), 'supplier_id' => $supplier, 'reason' => 'expired', 'items' => [['batch_id' => $batch, 'qty' => 1]]])->assertNotFound();
        $this->postJson('/api/v1/cheques', ['uuid' => $u(), 'customer_id' => $c['id'], 'bank' => 'ক', 'number' => '1', 'amount' => 1, 'due_on' => '2027-01-01'])->assertNotFound();
        $this->postJson('/api/v1/deposits', ['uuid' => $u(), 'item_id' => $item, 'customer_id' => $c['id'], 'qty' => 1, 'amount' => 0])->assertNotFound();
        $this->postJson('/api/v1/orders', ['uuid' => $u(), 'items' => [['product_id' => $p['id'], 'unit_id' => $p['units'][0]['id'], 'qty' => 1]]])->assertNotFound();
        foreach (['suppliers', 'purchases', 'claims', 'orders', 'cheques', 'halkhatas', 'deposits', 'customers/ages'] as $path) {
            $this->assertStringNotContainsString('আড়ত', json_encode($this->getJson("/api/v1/$path")->assertOk()->json(), JSON_UNESCAPED_UNICODE));
        }
        foreach (['suppliers', 'purchases', 'claims', 'orders', "suppliers/$supplier"] as $path) {
            $this->as($s['cashier'])->getJson("/api/v1/$path")->assertForbidden();
        }
    }

    public function test_the_catalog_still_loads_after_a_customer_was_reminded(): void
    {
        $s = $this->shop();
        $c = $this->as($s['owner'])->postJson('/api/v1/customers', ['uuid' => (string) Str::uuid(), 'name' => 'জামাল'])->assertOk()->json('customer');
        $this->postJson('/api/v1/shared', ['kind' => 'due', 'customer' => $c['uuid']])->assertOk();
        $this->assertNotNull($this->getJson('/api/v1/catalog')->assertOk()->json('customers.0.reminded_at'));
    }
}
