<?php

namespace App\Models;

use App\Models\Concerns\BelongsToShop;
use Illuminate\Database\Eloquent\Model;

class PurchaseItem extends Model
{
    use BelongsToShop;

    protected $guarded = ['id'];

    public $timestamps = false;

    public function product()
    {
        return $this->belongsTo(Product::class);
    }

    public function unit()
    {
        return $this->belongsTo(ProductUnit::class, 'product_unit_id');
    }

    public function purchase()
    {
        return $this->belongsTo(Purchase::class);
    }

    public function batch()
    {
        return $this->belongsTo(Batch::class);
    }
}
