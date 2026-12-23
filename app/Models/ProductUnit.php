<?php

namespace App\Models;

use App\Models\Concerns\BelongsToShop;
use Illuminate\Database\Eloquent\Model;

class ProductUnit extends Model
{
    use BelongsToShop;

    protected $guarded = ['id'];

    protected $casts = ['is_default' => 'boolean', 'active' => 'boolean'];

    public function product()
    {
        return $this->belongsTo(Product::class);
    }
}
