<?php

namespace Tests;

use App\Models\Admin;
use App\Models\Plan;
use App\Models\Shop;
use App\Support\Tenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Foundation\Testing\TestCase as BaseTestCase;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;

abstract class TestCase extends BaseTestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private int $phones = 0;

    /** @var array<string, array{code: string, seq: int}> by token */
    protected array $devices = [];

    /** @return array{shop: Shop, owner: string, manager: string, cashier: string} tokens by role */
    protected function shop(string $name = 'রহিম স্টোর', string $plan = 'enterprise'): array
    {
        $phone = '0171000'.str_pad((string) ++$this->phones, 4, '0', STR_PAD_LEFT);
        $answer = $this->postJson('/api/v1/auth/register', ['shop' => $name, 'name' => 'মালিক', 'login' => $phone, 'password' => 'secret-pass', 'device' => ['uuid' => (string) Str::uuid(), 'platform' => 'web']])->assertOk();
        $shop = Shop::query()->findOrFail($answer->json('shop.id'));
        $shop->update(['plan_id' => Plan::query()->where('code', $plan)->value('id')]);
        $tokens = ['owner' => $this->keep($answer)];
        foreach (['manager' => 0, 'cashier' => 500] as $role => $limit) {
            $login = '0181000'.str_pad((string) ++$this->phones, 4, '0', STR_PAD_LEFT);
            $this->as($tokens['owner'])->postJson('/api/v1/staff', ['name' => $role, 'login' => $login, 'password' => 'secret-pass', 'role' => $role, 'discount_limit_bp' => $limit])->assertOk();
            $tokens[$role] = $this->login($login);
        }

        return ['shop' => $shop->refresh()] + $tokens;
    }

    protected function login(string $login, ?string $device = null): string
    {
        return $this->keep($this->postJson('/api/v1/auth/login', ['login' => $login, 'password' => 'secret-pass', 'device' => ['uuid' => $device ?? (string) Str::uuid(), 'platform' => 'web']])->assertOk());
    }

    private function keep(TestResponse $answer): string
    {
        $token = $answer->json('token');
        $this->devices[$token] = ['code' => $answer->json('device.code'), 'seq' => $answer->json('device.last_no'), 'user' => $answer->json('user.id')];

        return $token;
    }

    protected function as(string $token): static
    {
        $this->app['auth']->forgetGuards();

        return $this->withHeader('Authorization', "Bearer $token");
    }

    protected function admin(): string
    {
        Admin::query()->firstOrCreate(['email' => 'root@example.com'], ['name' => 'Root', 'password' => 'secret-pass']);

        return $this->postJson('/api/v1/admin/login', ['email' => 'root@example.com', 'password' => 'secret-pass'])->assertOk()->json('token');
    }

    /** @return array<string, mixed> */
    protected function product(string $token, array $over = [], array $unit = []): array
    {
        return $this->as($token)->postJson('/api/v1/products', $over + ['name_bn' => 'চাল '.Str::random(4), 'base' => 'g', 'units' => [$unit + ['name_bn' => 'কেজি', 'name_en' => 'kg', 'factor' => 1000, 'retail' => 6800, 'is_default' => true]]])->assertOk()->json('product');
    }

    protected function buy(string $token, array $product, int $qty, int $cost, array $over = []): void
    {
        $this->as($token)->postJson('/api/v1/purchases', ['uuid' => (string) Str::uuid(), 'paid' => 0, 'paid_from' => 'cash', 'supplier' => ['name' => 'আড়ত'], 'items' => [$over + ['product_id' => $product['id'], 'unit_id' => $product['units'][0]['id'], 'qty' => $qty, 'cost' => $cost]]])->assertOk();
    }

    /** One line, paid in cash, as the app would send it. */
    protected function bill(string $token, array $product, int $qty, array $over = [], array $line = []): array
    {
        $unit = $product['units'][0];
        $line += ['product_id' => $product['id'], 'unit_id' => $unit['id'], 'qty' => $qty, 'unit_price' => $unit['retail']];
        $gross = $line['amount'] ?? intdiv(2 * $qty * $line['unit_price'] + $unit['factor'], 2 * $unit['factor']);
        $sub = $gross - ($line['discount'] ?? 0) - ($over['discount'] ?? 0);
        $total = intdiv($sub + 50, 100) * 100;

        return $over + ['uuid' => (string) Str::uuid(), 'memo_no' => $this->devices[$token]['code'].'-'.str_pad((string) ++$this->devices[$token]['seq'], 6, '0', STR_PAD_LEFT), 'sold_at' => now()->toIso8601String(), 'seller_id' => $this->devices[$token]['user'],
            'tier' => 'retail', 'public_token' => Str::random(32), 'discount' => 0, 'rounding' => $total - $sub, 'total' => $total, 'customer' => null, 'items' => [$line], 'payments' => [['method' => 'cash', 'amount' => $total]]];
    }

    protected function sync(string $token, array ...$bills): array
    {
        return $this->as($token)->postJson('/api/v1/sales/sync', ['sales' => $bills])->assertOk()->json('results');
    }

    protected function inShop(Shop $shop, callable $do): mixed
    {
        return Tenant::run($shop, $shop->users()->first(), $do);
    }
}
