<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class ChannelProvider extends Model
{
    protected $guarded = ['id'];

    protected $casts = ['config' => 'encrypted:array', 'tested_at' => 'datetime'];

    protected $hidden = ['config'];
}
