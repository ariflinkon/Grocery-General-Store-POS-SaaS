<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class ChannelSwitchLog extends Model
{
    protected $guarded = ['id'];

    public const UPDATED_AT = null;

    protected $casts = ['enabled' => 'boolean'];

    public function admin()
    {
        return $this->belongsTo(Admin::class);
    }
}
