<?php

namespace App\Services;

use App\Models\Branch;
use App\Models\Plan;
use App\Models\Shop;
use App\Models\User;
use App\Support\Tenant;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use RuntimeException;
use Throwable;

/**
 * The only door to geckox.net: one account, one checkout, one licence. It speaks the contract every online tool there uses
 * (docs/online-tools.md in GeckoX-Business-Hub), so nothing has to change on that side but one entry in its config/tools.php.
 */
class Geckox
{
    private const REFRESH_MINUTES = 15;

    public function ready(): bool
    {
        return filled(config('pos.geckox.secret'));
    }

    // ------------------------------------------------------------------ links

    public function signInUrl(string $state, string $area = 'app'): string
    {
        return $this->link('open').'?'.http_build_query(['state' => $state, 'area' => $area]);
    }

    public function startUrl(): string
    {
        return $this->link('start');
    }

    /** Packages, renewal and upgrade are bought there. */
    public function plansUrl(): string
    {
        return $this->link('plans');
    }

    private function link(string $page): string
    {
        return config('pos.geckox.url').'/tools/'.config('pos.product_code').'/'.$page;
    }

    // ------------------------------------------------------------------ signed calls

    public static function signature(string $secret, string $direction, string $path, string $timestamp, string $body): string
    {
        return hash_hmac('sha256', implode("\n", [$direction, $path, $timestamp, hash('sha256', $body)]), $secret);
    }

    /** @return array<string, mixed> */
    public function call(string $action, array $data, int $seconds = 8): array
    {
        if (! $this->ready()) {
            throw new RuntimeException('The shared secret with geckox.net is not set.');
        }
        $path = '/api/tools/'.config('pos.product_code').'/'.$action;
        $body = json_encode((object) $data, JSON_UNESCAPED_UNICODE);
        $time = (string) time();
        $answer = Http::timeout($seconds)->connectTimeout(3)->acceptJson()
            ->withHeaders(['X-GX-Timestamp' => $time, 'X-GX-Signature' => self::signature(config('pos.geckox.secret'), 'tool-to-site', $path, $time, $body)])
            ->withBody($body, 'application/json')->post(config('pos.geckox.url').$path)->throw()->json();

        return is_array($answer) ? $answer : throw new RuntimeException('geckox.net gave an unreadable answer.');
    }

    public function verify(Request $request): bool
    {
        $time = (string) $request->header('X-GX-Timestamp');

        return $this->ready() && ctype_digit($time) && abs(time() - (int) $time) <= 60
            && hash_equals(self::signature(config('pos.geckox.secret'), 'site-to-tool', '/'.$request->path(), $time, $request->getContent()), strtolower((string) $request->header('X-GX-Signature')));
    }

    // ------------------------------------------------------------------ shops

    /** Creates the shop of a GeckoX customer. Sending it twice does no harm. */
    public function openShop(array $account, ?array $access, string $name): Shop
    {
        return DB::transaction(function () use ($account, $access, $name) {
            if ($known = User::query()->where('geckox_user_id', $account['id'])->first()) {
                return $known->shop;
            }
            $shop = Shop::create(['uuid' => (string) Str::uuid(), 'name' => $name, 'phone' => $account['phone'] ?? null, 'source' => 'geckox', 'geckox_user_id' => $account['id'], 'settings' => [], 'status' => 'expired']);
            Tenant::run($shop, null, fn () => Branch::create(['name' => 'মূল দোকান', 'is_default' => true]));
            // An address that is in use here already stays with that person; this owner enters through GeckoX.
            $free = fn (string $column, ?string $value) => filled($value) && ! User::query()->where($column, $value)->exists() ? $value : null;
            User::create(['shop_id' => $shop->id, 'name' => $account['name'], 'email' => $free('email', $account['email'] ?? null), 'phone' => $free('phone', Phone::normalize($account['phone'] ?? null)), 'role' => 'owner', 'geckox_user_id' => $account['id']]);
            $this->apply($shop, $access);

            return $shop;
        });
    }

    /** Writes down what geckox.net says about the licence. */
    public function apply(Shop $shop, ?array $access): void
    {
        $until = $access === null ? null : ($access['grace_until'] ?? $access['ends_at'] ?? null);
        $running = in_array($access['status'] ?? null, ['active', 'grace'], true);
        $shop->update([
            'plan_id' => Plan::query()->where('code', $access['plan'] ?? '')->value('id') ?? $shop->plan_id ?? Plan::query()->where('active', true)->orderBy('sort')->value('id'),
            'status' => match (true) {
                in_array($access['status'] ?? null, ['suspended', 'revoked'], true) => 'suspended',
                $running => ($access['trial'] ?? false) ? 'trial' : 'active',
                default => 'expired',
            },
            'access_until' => $until === null ? null : Carbon::createFromTimestampUTC($until),
            'geckox_license' => $access['license'] ?? null, 'access_checked_at' => now(),
        ]);
    }

    public function stale(Shop $shop): bool
    {
        return $shop->source === 'geckox' && $this->ready() && ($shop->access_checked_at === null || $shop->access_checked_at->lt(now()->subMinutes(self::REFRESH_MINUTES)));
    }

    /** Asks again. When geckox.net is silent the last answer stays: a shop must not stop selling because a website is down. */
    public function refresh(Shop $shop): void
    {
        try {
            $answer = $this->call('access', ['user' => $shop->geckox_user_id], 4);
            $this->apply($shop, $answer['access'] ?? null);
        } catch (Throwable $e) {
            Log::info('geckox.net did not answer about a licence: '.$e::class);
            $shop->update(['access_checked_at' => now()]);   // ask again in a while, not on every call
        }
    }
}
