<?php

namespace App\Support;

use App\Models\Branch;
use App\Models\Device;
use App\Models\Shop;
use App\Models\User;
use LogicException;

/** The shop this request works for. Shop models cannot be read or written without one (BelongsToShop). */
final class Tenant
{
    private static ?Shop $shop = null;

    private static ?User $user = null;

    private static ?Device $device = null;

    private static ?Branch $branch = null;

    private static ?int $at = null;

    public static function enter(Shop $shop, ?User $user = null, ?Device $device = null): void
    {
        [self::$shop, self::$user, self::$device, self::$branch] = [$shop, $user, $device, null];
    }

    public static function leave(): void
    {
        self::$shop = self::$user = self::$device = self::$branch = null;
    }

    public static function idOrNull(): ?int
    {
        return self::$shop?->id;
    }

    public static function shop(): Shop
    {
        return self::$shop ?? throw new LogicException('No shop is chosen for this request.');
    }

    public static function id(): int
    {
        return self::shop()->id;
    }

    public static function user(): User
    {
        return self::$user ?? throw new LogicException('No person is chosen for this request.');
    }

    public static function device(): ?Device
    {
        return self::$device;
    }

    public static function branchId(): int
    {
        return self::$at ?? self::$device?->branch_id ?? (self::$branch ??= Branch::query()->where('is_default', true)->firstOrFail())->id;
    }

    /** Runs something as if in another branch of the same shop. */
    public static function inBranch(int $branchId, callable $do): mixed
    {
        [$before, self::$at] = [self::$at, Branch::query()->findOrFail($branchId)->id];
        try {
            return $do();
        } finally {
            self::$at = $before;
        }
    }

    /** Runs something for a shop outside a request: jobs, commands, seeders. */
    public static function run(Shop $shop, ?User $user, callable $do, ?Device $device = null): mixed
    {
        $before = [self::$shop, self::$user, self::$device, self::$branch];
        self::enter($shop, $user, $device);
        try {
            return $do();
        } finally {
            [self::$shop, self::$user, self::$device, self::$branch] = $before;
        }
    }
}
