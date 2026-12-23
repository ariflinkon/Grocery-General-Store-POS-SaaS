<?php

namespace App\Models;

use App\Models\Concerns\BelongsToShop;
use Illuminate\Database\Eloquent\Model;

class PushTarget extends Model
{
    use BelongsToShop;

    protected $guarded = ['id'];

    protected $casts = ['address' => 'encrypted'];

    public function user()
    {
        return $this->belongsTo(User::class);
    }
}
