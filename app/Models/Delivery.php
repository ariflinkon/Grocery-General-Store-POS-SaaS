<?php

namespace App\Models;

use App\Models\Concerns\BelongsToShop;
use Illuminate\Database\Eloquent\Model;

class Delivery extends Model
{
    use BelongsToShop;

    protected $guarded = ['id'];

    protected $casts = ['done_at' => 'datetime'];

    public function sale()
    {
        return $this->belongsTo(Sale::class);
    }
}
