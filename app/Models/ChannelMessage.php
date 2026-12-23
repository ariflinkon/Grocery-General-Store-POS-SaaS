<?php

namespace App\Models;

use App\Models\Concerns\BelongsToShop;
use Illuminate\Database\Eloquent\Model;

class ChannelMessage extends Model
{
    use BelongsToShop;

    protected $guarded = ['id'];

    protected $casts = ['vars' => 'array', 'next_at' => 'datetime', 'sent_at' => 'datetime'];
}
