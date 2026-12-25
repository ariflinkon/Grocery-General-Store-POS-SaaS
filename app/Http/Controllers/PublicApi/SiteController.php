<?php

namespace App\Http\Controllers\PublicApi;

use App\Domain\Dues;
use App\Http\Controllers\Controller;
use App\Models\Customer;
use App\Models\Plan;
use App\Models\Sale;
use App\Models\Shop;
use App\Services\Ai;
use App\Services\AutoMessages;
use App\Services\Brand;
use App\Services\Geckox;
use App\Services\Look;
use App\Support\Show;
use App\Support\Tenant;
use Illuminate\Http\Request;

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

    /** What is kept and why. A service that is off is not named, one that is on has to be. */
    public function privacy(Brand $brand, Ai $ai)
    {
        return view('public.privacy', $this->page($brand) + ['contact' => config('pos.support_email'), 'ai' => $ai->on()]);
    }

    /** The receipt behind a shared link. The address is 128 random bits, and the shop can switch it off. */
    public function receipt(string $token, Brand $brand)
    {
        $found = Sale::query()->withoutGlobalScope('shop')->where('public_token', $token)->where('link_revoked', false)->first(['id', 'shop_id']);
        abort_if($found === null, 404);
        $shop = Shop::query()->findOrFail($found->shop_id);
        $sale = Tenant::run($shop, null, fn () => Sale::query()->with(['items', 'payments', 'returns', 'customer'])->findOrFail($found->id));

        return response()->view('public.receipt', $this->page($brand) + ['shop' => $shop, 'sale' => $sale, 'wants' => $this->wants($shop, $sale->customer)])->withHeaders(self::PRIVATE);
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

        return response()->view('public.due', $this->page($brand) + ['shop' => $shop, 'wants' => $this->wants($shop, $data['customer'])] + $data)->withHeaders(self::PRIVATE);
    }

    /** The customer decides on their own page whether this shop may send messages. The question is only there when the shop can. */
    public function messages(Request $request, string $page, string $token)
    {
        $found = $page === 'r' ? Sale::query()->withoutGlobalScope('shop')->where('public_token', $token)->where('link_revoked', false)->first(['customer_id', 'shop_id'])
            : Customer::query()->withoutGlobalScope('shop')->where('link_token', $token)->first(['id as customer_id', 'shop_id']);
        abort_if($found?->customer_id === null, 404);
        Tenant::run(Shop::query()->findOrFail($found->shop_id), null, fn () => Customer::query()->findOrFail($found->customer_id)->update(['no_messages' => ! $request->boolean('want')]));

        return back();
    }

    /** @return bool|null null: nothing to ask */
    private function wants(Shop $shop, ?Customer $customer): ?bool
    {
        return $customer === null || app(AutoMessages::class)->open($shop) === [] ? null : ! $customer->no_messages;
    }

    public function branding(Brand $brand, Geckox $geckox)
    {
        return $brand->current() + ['register' => (bool) config('pos.open_registration'), 'geckox_login' => $geckox->ready() ? url('login') : null];
    }

    public function manifest(Brand $brand)
    {
        $b = $brand->current();

        return response()->json([
            'name' => $b['title_bn'], 'short_name' => mb_substr($b['name_bn'], 0, 12), 'lang' => 'bn', 'start_url' => asset('app/index.html'), 'scope' => asset('app/'), 'display' => 'standalone',
            'theme_color' => $b['primary'], 'background_color' => Brand::tokens()['color']['bg'],
            'icons' => [...($b['app'] === null ? [] : [['src' => $b['app'], 'sizes' => '512x512', 'type' => 'image/png']]), ['src' => $b['icon'], 'sizes' => 'any', 'type' => str_ends_with($b['icon'], '.svg') ? 'image/svg+xml' : 'image/png']],
        ])->header('Content-Type', 'application/manifest+json');
    }

    public function mark(string $kind, string $main, string $accent, ?string $name = null)
    {
        return response(Look::mark($kind, "#$main", "#$accent"), 200, ['Content-Type' => 'image/svg+xml', 'Cache-Control' => 'public, max-age=604800', 'X-Content-Type-Options' => 'nosniff', 'Content-Security-Policy' => "default-src 'none'; sandbox"]);
    }

    private function page(Brand $brand): array
    {
        return ['brand' => $brand->current(), 'tokens' => Brand::tokens(), 'show' => new Show(request('lang') !== 'en'), 'on' => Brand::lettersOn(...)];
    }
}
