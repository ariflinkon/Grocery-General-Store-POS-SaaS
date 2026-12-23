<?php

namespace App\Models;

use App\Models\Concerns\BelongsToShop;
use Illuminate\Database\Eloquent\Model;

class Attendance extends Model
{
    use BelongsToShop;

    protected $guarded = ['id'];

    protected $casts = ['in_at' => 'datetime', 'out_at' => 'datetime'];
}
