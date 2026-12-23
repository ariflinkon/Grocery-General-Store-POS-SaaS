<?php

namespace App\Models;

use App\Models\Concerns\BelongsToShop;
use Illuminate\Database\Eloquent\Model;

class Cheque extends Model
{
    use BelongsToShop;

    protected $guarded = ['id'];

    protected $casts = ['due_on' => 'date:Y-m-d', 'settled_at' => 'datetime'];

    public function customer()
    {
        return $this->belongsTo(Customer::class);
    }

    public function supplier()
    {
        return $this->belongsTo(Supplier::class);
    }
}
