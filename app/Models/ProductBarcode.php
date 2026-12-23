<?php

namespace App\Models;

use App\Models\Concerns\BelongsToShop;
use Illuminate\Database\Eloquent\Model;

class ProductBarcode extends Model
{
    use BelongsToShop;

    protected $guarded = ['id'];

    public $timestamps = false;
}
