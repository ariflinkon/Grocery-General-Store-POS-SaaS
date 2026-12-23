<?php

namespace App\Models;

use App\Models\Concerns\BelongsToShop;
use Illuminate\Database\Eloquent\Model;

class Purchase extends Model
{
    use BelongsToShop;

    protected $guarded = ['id'];

    protected $casts = ['purchased_at' => 'datetime'];

    public function items()
    {
        return $this->hasMany(PurchaseItem::class);
    }

    public function supplier()
    {
        return $this->belongsTo(Supplier::class);
    }

    public function photos()
    {
        return $this->hasMany(PurchasePhoto::class);
    }
}
