<?php

namespace App\Models;

use Illuminate\Foundation\Auth\User as Authenticatable;
use Laravel\Sanctum\HasApiTokens;

/** A person of one shop. Not under the shop scope, because signing in happens before the shop is known: always filter by shop_id. */
class User extends Authenticatable
{
    use HasApiTokens;

    public const ROLES = ['owner', 'manager', 'cashier'];

    /** What each role may do. The server checks these; the app only hides what is missing. */
    private const CAN = [
        'owner' => ['*'],
        'manager' => ['sell', 'approve', 'void', 'return', 'products', 'stock', 'purchase', 'cost', 'customers', 'cash', 'reports'],
        'cashier' => ['sell', 'return', 'customers', 'cash'],
    ];

    protected $guarded = ['id'];

    protected $hidden = ['password'];

    protected $casts = ['password' => 'hashed', 'active' => 'boolean'];

    public function shop()
    {
        return $this->belongsTo(Shop::class);
    }

    public function allows(string $ability): bool
    {
        $can = self::CAN[$this->role] ?? [];

        return in_array('*', $can, true) || in_array($ability, $can, true);
    }

    /** @return list<string> */
    public function abilities(): array
    {
        return array_values(array_filter(['sell', 'approve', 'void', 'return', 'products', 'stock', 'purchase', 'cost', 'customers', 'cash', 'reports', 'settings', 'staff'], $this->allows(...)));
    }
}
