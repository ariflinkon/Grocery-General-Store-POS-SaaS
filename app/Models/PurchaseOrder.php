<?php

namespace App\Models;

use App\Models\Concerns\BelongsToShop;
use Illuminate\Database\Eloquent\Model;

class PurchaseOrder extends Model
{
    use BelongsToShop;

    protected $guarded = ['id'];

    protected $casts = ['items' => 'array'];

    public function supplier()
    {
        return $this->belongsTo(Supplier::class);
    }
}
