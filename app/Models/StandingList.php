<?php

namespace App\Models;

use App\Models\Concerns\BelongsToShop;
use Illuminate\Database\Eloquent\Model;

class StandingList extends Model
{
    use BelongsToShop;

    protected $guarded = ['id'];

    protected $casts = ['items' => 'array'];
}
