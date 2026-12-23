<?php

namespace App\Models;

use App\Models\Concerns\BelongsToShop;
use Illuminate\Database\Eloquent\Model;

class SupplierClaim extends Model
{
    use BelongsToShop;

    protected $guarded = ['id'];

    protected $casts = ['settled_at' => 'datetime'];

    public function supplier()
    {
        return $this->belongsTo(Supplier::class);
    }

    public function items()
    {
        return $this->hasMany(SupplierClaimItem::class);
    }
}
