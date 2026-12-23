<?php

namespace App\Http\Middleware;

use App\Domain\DomainError;
use App\Models\Device;
use App\Models\User;
use App\Services\Geckox;
use App\Support\Tenant;
use Closure;
use Illuminate\Http\Request;

/** Every shop call starts here: who is it, which shop, which device. After this no query can see another shop. */
class EnterShop
{
    public function __construct(private Geckox $geckox) {}

    public function handle(Request $request, Closure $next)
    {
        $user = $request->user('sanctum');
        if (! $user instanceof User || ! $user->active) {
            throw new DomainError('signed_out', 'আবার লগইন করুন।', 'Please sign in again.', 401);
        }
        $shop = $user->shop;
        Tenant::enter($shop, $user);
        try {
            $device = Device::query()->where('uuid', $user->currentAccessToken()->name)->first();
            if ($device === null || $device->revoked_at !== null) {
                throw new DomainError('device_revoked', 'এই ডিভাইসের অনুমতি বন্ধ করা হয়েছে।', 'This device is no longer allowed.', 401);
            }
            Tenant::enter($shop, $user, $device);
            if ($device->last_seen_at === null || $device->last_seen_at->lt(now()->subMinutes(5))) {
                $device->forceFill(['last_seen_at' => now()])->save();
            }
            if ($this->geckox->stale($shop)) {
                $this->geckox->refresh($shop);
            }

            return $next($request);
        } finally {
            Tenant::leave();
        }
    }
}
