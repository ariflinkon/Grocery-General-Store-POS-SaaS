<?php

namespace App\Http\Controllers\Shop;

use App\Domain\DomainError;
use App\Domain\Period;
use App\Http\Controllers\Controller;
use App\Http\Present;
use App\Models\Branch;
use App\Models\Device;
use App\Models\User;
use App\Services\Geckox;
use App\Services\Notices;
use App\Services\Phone;
use App\Services\Uploads;
use App\Support\Audit;
use App\Support\Tenant;
use Illuminate\Http\Request;

class SettingsController extends Controller
{
    public function save(Request $request)
    {
        $data = $request->validate(['name' => 'required|string|max:160', 'phone' => 'nullable|string|max:20', 'address' => 'nullable|string|max:255', 'settings' => 'array',
            'settings.round_to' => 'in:0,100,500', 'settings.receipt_width' => 'in:58,80', 'settings.receipt_lang' => 'in:bn,en', 'settings.receipt_footer' => 'nullable|string|max:160',
            'settings.scale_prefix' => 'regex:/^2\d$/', 'settings.scale_value' => 'in:weight,price',
            'settings.vat' => 'boolean', 'settings.vat_bp' => 'integer|between:0,10000', 'settings.vat_bin' => 'nullable|string|max:30', 'settings.points' => 'boolean', 'settings.point_per' => 'integer|between:100,100000000', 'settings.point_value' => 'integer|between:1,100000',
            'settings.alert_discount_bp' => 'integer|between:0,10000', 'settings.mute' => 'array', 'settings.mute.*' => 'in:'.implode(',', Notices::KINDS), 'settings.summary_hour' => 'integer|between:0,23']);
        $shop = Tenant::shop();
        $settings = $data['settings'] ?? [];
        foreach (['round_to', 'receipt_width', 'vat_bp', 'point_per', 'point_value', 'alert_discount_bp', 'summary_hour'] as $number) {
            isset($settings[$number]) && $settings[$number] = (int) $settings[$number];
        }
        foreach (['vat', 'points'] as $switch) {
            isset($settings[$switch]) && $settings[$switch] = (bool) $settings[$switch];
        }
        if (($settings['vat'] ?? false) && blank($settings['vat_bin'] ?? $shop->setting('vat_bin'))) {
            throw new DomainError('bin_needed', 'VAT চালু করতে BIN নম্বর লাগবে।', 'VAT needs the BIN of the shop.');
        }
        ($settings['vat'] ?? null) !== null && $settings['vat'] !== $shop->setting('vat') && Audit::log('vat.'.($settings['vat'] ? 'on' : 'off'));
        $shop->update(['name' => $data['name'], 'phone' => $data['phone'] ?? null, 'address' => $data['address'] ?? null, 'settings' => array_merge($shop->settings, $settings)]);

        return ['shop' => Present::shop($shop)];
    }

    public function lock(Request $request)
    {
        Period::lock($request->validate(['until' => 'present|nullable|date_format:Y-m-d'])['until']);

        return ['shop' => Present::shop(Tenant::shop())];
    }

    /** The shop's own logo and Bangla QR. They have nothing to do with the look of the product. */
    public function picture(Request $request, string $kind, Uploads $uploads)
    {
        $request->validate(['file' => 'required|file|max:4096']);
        Tenant::shop()->update([$kind => $uploads->store($request->file('file'), 'shops/'.Tenant::shop()->uuid)]);

        return ['shop' => Present::shop(Tenant::shop())];
    }

    public function removePicture(string $kind)
    {
        Tenant::shop()->update([$kind => null]);

        return ['shop' => Present::shop(Tenant::shop())];
    }

    // ------------------------------------------------------------------ people

    public function staff()
    {
        return ['branches' => Branch::query()->orderBy('id')->get()->map(fn (Branch $b) => ['id' => $b->id, 'name' => $b->name, 'address' => $b->address, 'is_default' => $b->is_default]), 'staff' => User::query()->where('shop_id', Tenant::id())->orderBy('id')->get()->map(fn (User $u) => Present::person($u)),
            'devices' => Device::query()->orderBy('id')->get()->map(fn (Device $d) => ['id' => $d->id, 'code' => $d->code, 'name' => $d->name, 'platform' => $d->platform, 'last_seen_at' => $d->last_seen_at?->toIso8601String(), 'branch_id' => $d->branch_id, 'revoked' => $d->revoked_at !== null, 'this' => $d->id === Tenant::device()->id])];
    }

    public function saveStaff(Request $request, ?int $id = null)
    {
        $user = $id === null ? null : User::query()->where('shop_id', Tenant::id())->findOrFail($id);
        $data = $request->validate(['name' => 'required|string|max:120', 'login' => ($user === null ? 'required' : 'nullable').'|string|max:190', 'password' => ($user === null ? 'required' : 'nullable').'|string|min:6|max:100', 'role' => 'required|in:owner,manager,cashier', 'discount_limit_bp' => 'required|integer|between:0,10000', 'active' => 'boolean']);
        if ($user?->role === 'owner' && ($data['role'] !== 'owner' || ! ($data['active'] ?? true)) && User::query()->where(['shop_id' => Tenant::id(), 'role' => 'owner', 'active' => true])->count() < 2) {
            throw new DomainError('last_owner', 'দোকানে অন্তত একজন মালিক থাকতে হবে।', 'A shop needs at least one owner.');
        }
        $limit = Tenant::shop()->plan?->limit('users');
        $active = User::query()->where(['shop_id' => Tenant::id(), 'active' => true])->when($user, fn ($q) => $q->whereKeyNot($user->id))->count();
        if (($data['active'] ?? true) && $limit !== null && $active + 1 > $limit) {
            throw new DomainError('limit_users', "আপনার প্যাকেজে সর্বোচ্চ {$limit} জন ব্যবহার করতে পারে।", "Your package allows up to $limit people.", 403);
        }
        $fields = collect($data)->only(['name', 'role', 'discount_limit_bp', 'active'])->all();
        if (filled($data['login'] ?? null)) {
            $email = filter_var($data['login'], FILTER_VALIDATE_EMAIL) ? mb_strtolower($data['login']) : null;
            $phone = $email === null ? (Phone::normalize($data['login']) ?? throw new DomainError('login_format', 'সঠিক মোবাইল নম্বর বা ইমেইল লিখুন।', 'Enter a valid mobile number or e-mail.')) : null;
            if (User::query()->where($email !== null ? 'email' : 'phone', $email ?? $phone)->when($user, fn ($q) => $q->whereKeyNot($user->id))->exists()) {
                throw new DomainError('login_taken', 'এই মোবাইল বা ইমেইলে আগেই অ্যাকাউন্ট আছে।', 'This mobile or e-mail is in use already.');
            }
            $fields[$email !== null ? 'email' : 'phone'] = $email ?? $phone;
        }
        filled($data['password'] ?? null) && $fields['password'] = $data['password'];
        $user === null ? $user = User::create($fields + ['shop_id' => Tenant::id()])->refresh() : $user->update($fields);
        // A new password or a blocked person ends every open session of theirs, but not the one that made the change.
        if (isset($fields['password']) || ! $user->active) {
            $user->tokens()->when($user->id === Tenant::user()->id, fn ($q) => $q->whereKeyNot(Tenant::user()->currentAccessToken()->getKey()))->delete();
        }
        Audit::log('staff.save', $user->name, ['role' => $user->role, 'active' => $user->active]);

        return ['person' => Present::person($user)];
    }

    public function device(Request $request, int $id)
    {
        $data = $request->validate(['revoked' => 'required|boolean', 'name' => 'nullable|string|max:120', 'branch_id' => 'nullable|integer']);
        $device = Device::query()->findOrFail($id);
        isset($data['branch_id']) && $device->branch_id = Branch::query()->findOrFail($data['branch_id'])->id;
        $moved = $device->isDirty('branch_id');
        if ($data['revoked'] && $device->id === Tenant::device()->id) {
            throw new DomainError('own_device', 'যে ডিভাইসে আছেন সেটি বন্ধ করা যাবে না।', 'You cannot block the device you are using.');
        }
        $device->update(['revoked_at' => $data['revoked'] ? now() : null, 'name' => $data['name'] ?? $device->name]);
        Audit::log($moved ? 'device.branch' : 'device.'.($data['revoked'] ? 'block' : 'allow'), $device->code);

        return $this->staff();
    }

    public function saveBranch(Request $request)
    {
        $data = $request->validate(['id' => 'nullable|integer', 'name' => 'required|string|max:120', 'address' => 'nullable|string|max:255']);
        $branch = isset($data['id']) ? Branch::query()->findOrFail($data['id']) : new Branch;
        if (! $branch->exists) {
            $limit = Tenant::shop()->plan?->limit('branches');
            if (! Tenant::shop()->plan?->has('branches') || ($limit !== null && Branch::query()->count() >= $limit)) {
                throw new DomainError('limit_branches', 'আপনার প্যাকেজে আর ব্রাঞ্চ খোলা যাবে না।', 'Your package does not allow more branches.', 403);
            }
        }
        $branch->fill(['name' => $data['name'], 'address' => $data['address'] ?? null])->save();
        Audit::log('branch.save', $branch->name);

        return $this->staff();
    }

    /** Buying is on the website. The apps on phones do not show this page at all. */
    public function subscription(Geckox $geckox)
    {
        return ['shop' => Present::shop(Tenant::shop()), 'buy_url' => $geckox->ready() ? $geckox->plansUrl() : null];
    }
}
