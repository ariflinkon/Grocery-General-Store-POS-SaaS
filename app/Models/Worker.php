<?php

namespace App\Models;

use App\Models\Concerns\BelongsToShop;
use Illuminate\Database\Eloquent\Model;

class Worker extends Model
{
    use BelongsToShop;

    protected $guarded = ['id'];

    protected $casts = ['joined_on' => 'date:Y-m-d', 'active' => 'boolean'];

    public function user()
    {
        return $this->belongsTo(User::class);
    }
}
