<?php

namespace App\Models;

use App\Models\Concerns\BelongsToShop;
use Illuminate\Database\Eloquent\Model;

class Supplier extends Model
{
    use BelongsToShop;

    protected $guarded = ['id'];

    protected $casts = ['visit_days' => 'array'];
}
