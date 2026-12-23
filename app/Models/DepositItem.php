<?php

namespace App\Models;

use App\Models\Concerns\BelongsToShop;
use Illuminate\Database\Eloquent\Model;

class DepositItem extends Model
{
    use BelongsToShop;

    protected $guarded = ['id'];

    protected $casts = ['active' => 'boolean'];
}
