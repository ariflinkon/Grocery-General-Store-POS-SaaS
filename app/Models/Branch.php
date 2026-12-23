<?php

namespace App\Models;

use App\Models\Concerns\BelongsToShop;
use Illuminate\Database\Eloquent\Model;

class Branch extends Model
{
    use BelongsToShop;

    protected $guarded = ['id'];

    protected $casts = ['is_default' => 'boolean'];
}
