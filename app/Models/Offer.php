<?php

namespace App\Models;

use App\Models\Concerns\BelongsToShop;
use Illuminate\Database\Eloquent\Model;

class Offer extends Model
{
    use BelongsToShop;

    protected $guarded = ['id'];

    protected $casts = ['rule' => 'array', 'members_only' => 'boolean', 'ended_at' => 'datetime'];
}
