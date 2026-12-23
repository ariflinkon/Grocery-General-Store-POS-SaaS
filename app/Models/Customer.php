<?php

namespace App\Models;

use App\Models\Concerns\BelongsToShop;
use Illuminate\Database\Eloquent\Model;

class Customer extends Model
{
    use BelongsToShop;

    protected $guarded = ['id'];

    protected $casts = ['due_date' => 'date:Y-m-d', 'reminded_at' => 'datetime'];

    public function entries()
    {
        return $this->hasMany(DueEntry::class);
    }
}
