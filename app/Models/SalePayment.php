<?php

namespace App\Models;

use App\Models\Concerns\BelongsToShop;
use Illuminate\Database\Eloquent\Model;

class SalePayment extends Model
{
    use BelongsToShop;

    protected $guarded = ['id'];

    public $timestamps = false;
}
