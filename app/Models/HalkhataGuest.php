<?php

namespace App\Models;

use App\Models\Concerns\BelongsToShop;
use Illuminate\Database\Eloquent\Model;

class HalkhataGuest extends Model
{
    use BelongsToShop;

    public $timestamps = false;

    protected $guarded = ['id'];

    protected $casts = ['invited_at' => 'datetime'];

    public function customer()
    {
        return $this->belongsTo(Customer::class);
    }
}
