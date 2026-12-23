<?php

namespace App\Http\Controllers\Shop;

use App\Domain\DomainError;
use App\Http\Controllers\Controller;
use App\Http\Present;
use App\Models\Branch;
use App\Models\Device;
use App\Models\OtpCode;
use App\Models\Plan;
use App\Models\Sale;
use App\Models\Shop;
use App\Models\User;
use App\Services\InternalMessenger;
use App\Services\Phone;
use App\Support\Audit;
use App\Support\Tenant;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

/** E-mail or mobile and password, as on GeckoX. An owner can also come in with the GeckoX account (GeckoxController). */
class AuthController extends Controller
{
    private const DEVICE = ['device.uuid' => 'required|uuid', 'device.platform' => 'required|in:web,android,ios', 'device.name' => 'nullable|string|max:120'];

    public function login(Request $request)
    {
        $data = $request->validate(['login' => 'required|string|max:190', 'password' => 'required|string|max:100'] + self::DEVICE);
        $user = $this->find($data['login']);
        // The same work for an unknown name, so the answer time tells nothing.
        $fits = Hash::check($data['password'], $user?->password ?? '$2y$12$C6UzMDM.H6dfI/f/IKcEeO7ZyIrHWb8Q8wFkP0v5dU2Jp8E3PnUbe');
        if ($user === null || $user->password === null || ! $fits || ! $user->active) {
            throw new DomainError('login_failed', 'মোবাইল/ইমেইল বা পাসওয়ার্ড মিলছে না।', 'The mobile/e-mail or password is wrong.');
        }

        return $this->enter($user, $data['device']);
    }

    public function register(Request $request)
    {
        abort_unless(config('pos.open_registration'), 404);
        $data = $request->validate(['shop' => 'required|string|max:160', 'name' => 'required|string|max:120', 'login' => 'required|string|max:190', 'password' => 'required|string|min:8|max:100'] + self::DEVICE);
        [$column, $value] = $this->address($data['login']);
        if (User::query()->where($column, $value)->exists()) {
            throw new DomainError('login_taken', 'এই মোবাইল বা ইমেইলে আগেই অ্যাকাউন্ট আছে। লগইন করুন।', 'There is an account with this mobile or e-mail already.');
        }
        $plan = Plan::query()->where('active', true)->where('trial_days', '>', 0)->orderByDesc('sort')->first() ?? throw new DomainError('no_trial', 'এখন নতুন ট্রায়াল নেওয়া যাচ্ছে না।', 'No trial is open now.');
        $user = DB::transaction(function () use ($data, $column, $value, $plan) {
            $shop = Shop::create(['uuid' => (string) Str::uuid(), 'name' => $data['shop'], 'phone' => $column === 'phone' ? $value : null, 'plan_id' => $plan->id, 'status' => 'trial', 'access_until' => now()->addDays($plan->trial_days), 'settings' => []]);
            Tenant::run($shop, null, fn () => Branch::create(['name' => 'মূল দোকান', 'is_default' => true]));

            return User::create(['shop_id' => $shop->id, 'name' => $data['name'], $column => $value, 'password' => $data['password'], 'role' => 'owner'])->refresh();
        });

        return $this->enter($user, $data['device']);
    }

    /** Swaps the one-time code of a GeckoX sign-in for a token, so no token is ever in an address. */
    public function handoff(Request $request)
    {
        $data = $request->validate(['code' => 'required|string|max:64'] + self::DEVICE);
        $user = User::query()->find(Cache::pull('handoff:'.hash('sha256', $data['code'])));
        if ($user === null || ! $user->active) {
            throw new DomainError('code_used', 'লিংকের সময় শেষ। আবার লগইন করুন।', 'This link has expired. Please sign in again.');
        }

        return $this->enter($user, $data['device']);
    }

    public function me()
    {
        $device = Tenant::device();

        return Present::me(Tenant::user(), Tenant::shop()) + ['device' => ['code' => $device->code, 'last_no' => $this->lastNo($device)]];
    }

    public function logout()
    {
        Tenant::user()->currentAccessToken()->delete();

        return ['ok' => true];
    }

    // ------------------------------------------------------------------ forgotten password

    public function forgot(Request $request, InternalMessenger $messages)
    {
        $data = $request->validate(['login' => 'required|string|max:190']);
        $user = $this->find($data['login']);
        if ($user?->active && ! OtpCode::query()->where('user_id', $user->id)->where('created_at', '>', now()->subMinute())->exists()) {
            $code = (string) random_int(100000, 999999);
            $row = OtpCode::create(['user_id' => $user->id, 'code_hash' => Hash::make($code), 'expires_at' => now()->addMinutes(10)]);
            $way = $messages->send($user, 'login_otp', 'পাসওয়ার্ড বদলানোর কোড', "আপনার কোড: $code\nকোডটি ১০ মিনিট চলবে। কাউকে বলবেন না।");
            $row->update(['sent_via' => $way]);
        }

        return ['ok' => true];   // the same answer whether the account exists or not
    }

    public function reset(Request $request)
    {
        $data = $request->validate(['login' => 'required|string|max:190', 'code' => 'required|string|max:10', 'password' => 'required|string|min:8|max:100']);
        $wrong = new DomainError('otp_wrong', 'কোড ভুল বা সময় শেষ।', 'The code is wrong or too old.');
        $user = $this->find($data['login']) ?? throw $wrong;
        $row = OtpCode::query()->where('user_id', $user->id)->whereNull('used_at')->where('expires_at', '>', now())->latest('id')->first() ?? throw $wrong;
        // Counted before the check and in one step, so parallel guesses do not get extra tries.
        if (OtpCode::query()->whereKey($row->id)->where('attempts', '<', 5)->increment('attempts') === 0 || ! Hash::check($data['code'], $row->code_hash)) {
            throw $wrong;
        }
        $row->update(['used_at' => now()]);
        $user->update(['password' => $data['password']]);
        $user->tokens()->delete();

        return ['ok' => true];
    }

    // ------------------------------------------------------------------ helpers

    private function enter(User $user, array $wanted): array
    {
        return Tenant::run($user->shop, $user, function () use ($user, $wanted) {
            $device = Device::query()->where('uuid', $wanted['uuid'])->first() ?? $this->newDevice($wanted);
            if ($device->revoked_at !== null) {
                throw new DomainError('device_revoked', 'এই ডিভাইসের অনুমতি বন্ধ করা হয়েছে। মালিককে বলুন।', 'This device was blocked by the owner.', 403);
            }
            $user->tokens()->where('name', $device->uuid)->delete();
            Audit::log('login', $device->code);

            return Present::me($user, $user->shop) + ['token' => $user->createToken($device->uuid)->plainTextToken, 'device' => ['code' => $device->code, 'last_no' => $this->lastNo($device)]];
        });
    }

    private function newDevice(array $wanted): Device
    {
        return DB::transaction(function () use ($wanted) {
            Shop::query()->whereKey(Tenant::id())->lockForUpdate()->first();
            [$n, $code] = [Device::query()->count(), ''];
            do {   // A … Z, AA, AB …
                $code = chr(65 + $n % 26).$code;
                $n = intdiv($n, 26) - 1;
            } while ($n >= 0);

            return Device::create(['branch_id' => Tenant::branchId(), 'uuid' => $wanted['uuid'], 'code' => $code, 'platform' => $wanted['platform'], 'name' => $wanted['name'] ?? null])->refresh();
        });
    }

    private function lastNo(Device $device): int
    {
        $last = Sale::query()->where('device_id', $device->id)->latest('id')->limit(200)->pluck('memo_no');

        return (int) $last->map(fn (string $memo) => (int) substr($memo, strlen($device->code) + 1))->max();
    }

    /** @return array{0: 'email'|'phone', 1: string} */
    private function address(string $login): array
    {
        if (filter_var($login, FILTER_VALIDATE_EMAIL)) {
            return ['email', mb_strtolower($login)];
        }

        return ['phone', Phone::normalize($login) ?? throw new DomainError('login_format', 'সঠিক মোবাইল নম্বর বা ইমেইল লিখুন।', 'Enter a valid mobile number or e-mail.')];
    }

    private function find(string $login): ?User
    {
        [$column, $value] = $this->address(trim($login));

        return User::query()->where($column, $value)->first();
    }
}
