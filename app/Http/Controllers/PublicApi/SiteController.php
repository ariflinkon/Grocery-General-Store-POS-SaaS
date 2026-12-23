<?php

namespace App\Http\Controllers\PublicApi;

use App\Domain\Dues;
use App\Http\Controllers\Controller;
use App\Models\Customer;
use App\Models\Plan;
use App\Models\Sale;
use App\Models\Shop;
use App\Services\Brand;
use App\Services\Geckox;
use App\Support\Show;
use App\Support\Tenant;

class SiteController extends Controller
{
    private const PRIVATE = ['X-Robots-Tag' => 'noindex', 'Cache-Control' => 'private, no-store', 'Referrer-Policy' => 'no-referrer'];

    public function home(Brand $brand, Geckox $geckox)
    {
        return view('public.home', $this->page($brand) + [
            'plans' => Plan::query()->where('active', true)->whereNotNull('price_month')->orderBy('sort')->get(),
            'trial' => config('pos.open_registration') ? (int) Plan::query()->where('active', true)->orderByDesc('sort')->value('trial_days') : 0,
            'buy' => $geckox->ready() ? $geckox->plansUrl() : null,
        ]);
    }

    /** The receipt behind a shared link. The address is 128 random bits, and the shop can switch it off. */
    public function receipt(string $token, Brand $brand)
    {
        $found = Sale::query()->withoutGlobalScope('shop')->where('public_token', $token)->where('link_revoked', false)->first(['id', 'shop_id']);
        abort_if($found === null, 404);
        $shop = Shop::query()->findOrFail($found->shop_id);
        $sale = Tenant::run($shop, null, fn () => Sale::query()->with(['items', 'payments', 'returns'])->findOrFail($found->id));

        return response()->view('public.receipt', $this->page($brand) + ['shop' => $shop, 'sale' => $sale])->withHeaders(self::PRIVATE);
    }

    /** What a customer owes, for that customer. The shop can take the address back at any time. */
    public function dueBook(string $token, Brand $brand, Dues $dues)
    {
        $found = Customer::query()->withoutGlobalScope('shop')->where('link_token', $token)->first(['id', 'shop_id']);
        abort_if($found === null, 404);
        $shop = Shop::query()->findOrFail($found->shop_id);
        $month = request()->validate(['month' => 'nullable|date_format:Y-m'])['month'] ?? now('Asia/Dhaka')->format('Y-m');
        $data = Tenant::run($shop, null, function () use ($found, $dues, $month) {
            $customer = Customer::query()->findOrFail($found->id);

            return ['customer' => $customer, 'due' => $dues->owed($customer->id), 'month' => $dues->statement($customer, $month)];
        });

        return response()->view('public.due', $this->page($brand) + ['shop' => $shop] + $data)->withHeaders(self::PRIVATE);
    }

    public function branding(Brand $brand, Geckox $geckox)
    {
        return $brand->current() + ['register' => (bool) config('pos.open_registration'), 'geckox_login' => $geckox->ready() ? url('login') : null];
    }

    public function manifest(Brand $brand)
    {
        $b = $brand->current();

        return response()->json([
            'name' => $b['name_bn'], 'short_name' => mb_substr($b['name_bn'], 0, 12), 'lang' => 'bn', 'start_url' => asset('app/index.html'), 'scope' => asset('app/'), 'display' => 'standalone',
            'theme_color' => $b['primary'], 'background_color' => Brand::tokens()['color']['bg'],
            'icons' => [['src' => $b['icon'], 'sizes' => str_ends_with($b['icon'], '.svg') ? 'any' : '512x512', 'type' => str_ends_with($b['icon'], '.svg') ? 'image/svg+xml' : 'image/png']],
        ])->header('Content-Type', 'application/manifest+json');
    }

    private function page(Brand $brand): array
    {
        return ['brand' => $brand->current(), 'tokens' => Brand::tokens(), 'show' => new Show(request('lang') !== 'en'), 'on' => Brand::lettersOn(...)];
    }
}
