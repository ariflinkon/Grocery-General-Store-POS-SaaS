<?php

namespace App\Models;

use App\Models\Concerns\BelongsToShop;
use Illuminate\Database\Eloquent\Model;

class Product extends Model
{
    use BelongsToShop;

    protected $guarded = ['id'];

    protected $casts = ['track_expiry' => 'boolean', 'on_price_list' => 'boolean', 'active' => 'boolean'];

    public function units()
    {
        return $this->hasMany(ProductUnit::class)->orderBy('sort')->orderBy('id');
    }

    public function barcodes()
    {
        return $this->hasMany(ProductBarcode::class);
    }

    public function batches()
    {
        return $this->hasMany(Batch::class);
    }

    public function category()
    {
        return $this->belongsTo(Category::class);
    }
}
