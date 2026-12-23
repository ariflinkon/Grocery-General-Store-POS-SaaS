<?php

namespace App\Models;

use App\Models\Concerns\BelongsToShop;
use Illuminate\Database\Eloquent\Model;

class SaleReturnItem extends Model
{
    use BelongsToShop;

    protected $guarded = ['id'];

    public $timestamps = false;

    protected $casts = ['damaged' => 'boolean'];
}
