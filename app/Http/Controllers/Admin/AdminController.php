<?php

namespace App\Http\Controllers\Admin;

use App\Domain\DomainError;
use App\Http\Controllers\Controller;
use App\Models\Admin;
use App\Models\AuditLog;
use App\Models\Branding;
use App\Models\ChannelSwitchLog;
use App\Models\InternalMessage;
use App\Models\Plan;
use App\Models\Shop;
use App\Services\Backup;
use App\Services\Brand;
use App\Services\Channels;
use App\Services\Geckox;
use App\Services\Uploads;
use App\Support\Audit;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;

/** The super administrator's panel. It sees shops as customers of the service: name, package and size, never a price, a bill or a debt. */
class AdminController extends Controller
{
    /** What a package may switch on. Only things that exist: a new feature adds itself here. */
    public const FEATURES = ['wholesale', 'repacking', 'stock_audit', 'barcode_labels', 'offers', 'loyalty', 'delivery', 'staff_pay', 'branches'];

    public const LIMITS = ['users', 'products', 'branches'];

    public function login(Request $request)
    {
        $data = $request->validate(['email' => 'required|email', 'password' => 'required|string|max:100']);
        $admin = Admin::query()->where('email', mb_strtolower($data['email']))->first();
        $fits = Hash::check($data['password'], $admin?->password ?? '$2y$12$C6UzMDM.H6dfI/f/IKcEeO7ZyIrHWb8Q8wFkP0v5dU2Jp8E3PnUbe');
        if (! $fits || ! $admin?->active) {
            throw new DomainError('login_failed', 'ইমেইল বা পাসওয়ার্ড মিলছে না।', 'The e-mail or password is wrong.');
        }

        return ['token' => $admin->createToken('admin', ['*'], now()->addHours(12))->plainTextToken, 'admin' => ['name' => $admin->name, 'email' => $admin->email]];
    }

    public function logout(Request $request)
    {
        $request->user('sanctum')->currentAccessToken()->delete();

        return ['ok' => true];
    }

    /** The administrator's own password. Every other sign-in with the old one ends. */
    public function password(Request $request)
    {
        $data = $request->validate(['now' => 'required|string|max:100', 'next' => 'required|string|min:12|max:72']);
        $admin = $request->user('sanctum');
        if (! Hash::check($data['now'], $admin->password)) {
            throw new DomainError('wrong_password', 'এখনকার পাসওয়ার্ড মিলছে না।', 'The present password is wrong.');
        }
        $admin->update(['password' => $data['next']]);
        $admin->tokens()->whereKeyNot($admin->currentAccessToken()->getKey())->delete();
        Audit::log('admin.password');

        return ['ok' => true];
    }

    // ------------------------------------------------------------------ branding

    public function branding(Brand $brand)
    {
        return ['current' => $brand->current(), 'history' => Branding::query()->latest('id')->limit(20)->get()->map(fn (Branding $b) => $brand->describe($b) + ['at' => $b->created_at->toIso8601String(), 'reverted_from' => $b->reverted_from])];
    }

    public function saveBranding(Request $request, Brand $brand, Uploads $uploads)
    {
        $hex = ['required', 'regex:/^#[0-9A-Fa-f]{6}$/'];
        $data = $request->validate(['name_bn' => 'required|string|max:120', 'name_en' => 'required|string|max:120', 'primary' => $hex, 'accent' => $hex, 'logo_light' => 'nullable|file|max:2048', 'logo_dark' => 'nullable|file|max:2048', 'icon' => 'nullable|file|max:2048']);
        $row = $brand->base();
        foreach (['logo_light', 'logo_dark', 'icon'] as $file) {
            $request->hasFile($file) && $row[$file] = $uploads->store($request->file($file), 'brand', allowSvg: true);
        }
        $row = array_merge($row, ['name_bn' => $data['name_bn'], 'name_en' => $data['name_en'], 'primary' => strtoupper($data['primary']), 'accent' => strtoupper($data['accent'])]);
        $brand->save($row, $request->user('sanctum')->id);
        Audit::log('branding.save');

        return $this->branding($brand);
    }

    /** Back to an earlier look. id 0 is the look the product came with. */
    public function revertBranding(Request $request, Brand $brand)
    {
        $id = (int) $request->validate(['version' => 'required|integer|min:0'])['version'];
        $old = $id === 0 ? null : Branding::query()->findOrFail($id);
        $row = $old?->only(['name_bn', 'name_en', 'logo_light', 'logo_dark', 'icon', 'primary', 'accent'])
            ?? ['name_bn' => config('pos.brand.name_bn'), 'name_en' => config('pos.brand.name_en'), 'primary' => Brand::tokens()['color']['primary'], 'accent' => Brand::tokens()['color']['accent']];
        $brand->save($row, $request->user('sanctum')->id, $id);
        Audit::log('branding.revert', (string) $id);

        return $this->branding($brand);
    }

    // ------------------------------------------------------------------ channels

    public function channels(Channels $channels)
    {
        return $channels->table() + ['log' => ChannelSwitchLog::query()->with('admin')->latest('id')->limit(100)->get()->map(fn (ChannelSwitchLog $l) => ['id' => $l->id, 'by' => $l->admin?->name, 'product' => $l->product_code, 'channel' => $l->channel, 'enabled' => $l->enabled, 'at' => $l->created_at->toIso8601String()]),
            'shares' => DB::table('share_events')->where('created_at', '>=', now()->subDays(30))->groupBy('kind')->selectRaw('kind, count(*) as n')->pluck('n', 'kind')];
    }

    public function setChannel(Request $request, Channels $channels)
    {
        $data = $request->validate(['product' => 'required|string|max:40', 'channel' => 'required|string|max:30', 'enabled' => 'required|boolean']);
        $channels->set($request->user('sanctum'), $data['product'], $data['channel'], $data['enabled']);

        return $this->channels($channels);
    }

    // ------------------------------------------------------------------ packages

    public function plans()
    {
        $shops = Shop::query()->groupBy('plan_id')->selectRaw('plan_id, count(*) as n')->pluck('n', 'plan_id');

        return ['features' => self::FEATURES, 'limits' => self::LIMITS, 'channels' => Channels::AUTO, 'plans' => Plan::query()->orderBy('sort')->get()->map(fn (Plan $p) => $p->only(['id', 'code', 'name_bn', 'name_en', 'sort', 'active', 'trial_days', 'price_month', 'price_half', 'price_year', 'limits', 'features', 'channels']) + ['shops' => $shops[$p->id] ?? 0])];
    }

    public function savePlan(Request $request, ?int $id = null)
    {
        $plan = $id === null ? null : Plan::query()->findOrFail($id);
        $price = 'nullable|integer|min:0|max:1000000000';
        $rules = ['name_bn' => 'required|string|max:80', 'name_en' => 'required|string|max:80', 'sort' => 'required|integer|min:0', 'active' => 'required|boolean', 'trial_days' => 'required|integer|between:0,90', 'price_month' => $price, 'price_half' => $price, 'price_year' => $price, 'limits' => 'required|array', 'features' => 'required|array', 'channels' => 'required|array'];
        $plan === null && $rules['code'] = 'required|string|max:40|regex:/^[a-z0-9-]+$/|unique:plans,code';   // fixed later: shops and GeckoX refer to it
        foreach (self::LIMITS as $l) {
            $rules["limits.$l"] = 'present|nullable|integer|min:1';
        }
        foreach (self::FEATURES as $f) {
            $rules["features.$f"] = 'required|boolean';
        }
        foreach (Channels::AUTO as $c) {
            $rules["channels.$c.allowed"] = 'required|boolean';
            $rules["channels.$c.quota"] = 'required|integer|min:0|max:10000000';
        }
        $data = $request->validate($rules);
        $plan === null ? Plan::create($data) : $plan->update($data);
        Audit::log('plan.save', $plan->code ?? $data['code']);

        return $this->plans();
    }

    // ------------------------------------------------------------------ shops

    public function shops(Request $request)
    {
        $q = (string) $request->query('q');
        $like = '%'.addcslashes($q, '%_\\').'%';
        $page = Shop::query()->with('plan')->withCount(['users'])->when($q !== '', fn ($w) => $w->where(fn ($x) => $x->where('name', 'like', $like)->orWhere('phone', 'like', $like)->orWhereHas('users', fn ($u) => $u->where('email', 'like', $like)->orWhere('phone', 'like', $like))))->latest('id')->simplePaginate(50);
        $ids = $page->pluck('id');
        $count = fn (string $table) => DB::table($table)->whereIn('shop_id', $ids)->groupBy('shop_id')->selectRaw('shop_id, count(*) as n')->pluck('n', 'shop_id');
        [$products, $sales] = [$count('products'), $count('sales')];

        return ['shops' => $page->getCollection()->map(fn (Shop $s) => ['id' => $s->id, 'name' => $s->name, 'phone' => $s->phone, 'source' => $s->source, 'license' => $s->geckox_license, 'plan_id' => $s->plan_id, 'plan' => $s->plan?->name_bn, 'status' => $s->status, 'access_until' => $s->access_until?->toIso8601String(), 'writable' => $s->writable(),
            'users' => $s->users_count, 'products' => $products[$s->id] ?? 0, 'bills' => $sales[$s->id] ?? 0, 'created_at' => $s->created_at->toIso8601String()]), 'more' => $page->hasMorePages()];
    }

    /** For shops that did not buy on GeckoX. A GeckoX shop's term comes from its licence, so changing it here would not last. */
    public function saveShop(Request $request, int $id)
    {
        $shop = Shop::query()->findOrFail($id);
        $data = $request->validate(['plan_id' => 'required|integer|exists:plans,id', 'access_until' => 'required|date', 'suspended' => 'required|boolean', 'reason' => 'required|string|max:190']);
        if ($shop->source === 'geckox') {
            throw new DomainError('managed_elsewhere', 'এই দোকানের মেয়াদ GeckoX-এর লাইসেন্স থেকে আসে। সেখানেই বদলান।', 'This shop\'s term comes from its GeckoX licence. Change it there.');
        }
        $until = Carbon::parse($data['access_until'], 'Asia/Dhaka')->endOfDay()->utc();
        $shop->update(['plan_id' => $data['plan_id'], 'access_until' => $until, 'status' => $data['suspended'] ? 'suspended' : ($until->isPast() ? 'expired' : 'active')]);
        Audit::log('shop.access', $shop->name, ['plan' => $data['plan_id'], 'until' => $until->toDateString(), 'suspended' => $data['suspended'], 'reason' => $data['reason']], $shop->id);

        return ['ok' => true];
    }

    // ------------------------------------------------------------------ system

    public function system(Geckox $geckox, Backup $backup)
    {
        return [
            'geckox' => ['ready' => $geckox->ready(), 'url' => config('pos.geckox.url'), 'code' => config('pos.product_code')],
            'mail' => ['ready' => ! in_array(config('mail.default'), ['log', 'array'], true)],
            'backup' => $backup->last(),
            'internal' => InternalMessage::query()->where('created_at', '>=', now()->subDays(30))->groupBy('channel', 'state')->selectRaw('channel, state, count(*) as n')->get(),
            'log' => AuditLog::query()->where('actor_type', 'admin')->latest('id')->limit(100)->get()->map(fn (AuditLog $l) => ['id' => $l->id, 'action' => $l->action, 'subject' => $l->subject, 'meta' => $l->meta, 'at' => $l->created_at->toIso8601String()]),
        ];
    }
}
