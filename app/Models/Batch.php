<?php

namespace App\Models;

use App\Models\Concerns\BelongsToShop;
use Illuminate\Database\Eloquent\Model;

class Batch extends Model
{
    use BelongsToShop;

    protected $guarded = ['id'];

    protected $casts = ['expiry' => 'date:Y-m-d', 'is_shortfall' => 'boolean'];

    public function product()
    {
        return $this->belongsTo(Product::class);
    }
}
