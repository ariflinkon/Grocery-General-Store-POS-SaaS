<?php

namespace App\Models;

use App\Models\Concerns\BelongsToShop;
use Illuminate\Database\Eloquent\Model;

class Device extends Model
{
    use BelongsToShop;

    protected $guarded = ['id'];

    protected $casts = ['last_seen_at' => 'datetime', 'revoked_at' => 'datetime'];
}
