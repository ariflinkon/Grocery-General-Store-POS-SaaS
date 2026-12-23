<?php

namespace App\Models;

use App\Models\Concerns\BelongsToShop;
use Illuminate\Database\Eloquent\Model;

class CashSession extends Model
{
    use BelongsToShop;

    protected $guarded = ['id'];

    protected $casts = ['opened_at' => 'datetime', 'closed_at' => 'datetime', 'notes' => 'array'];

    public function opener()
    {
        return $this->belongsTo(User::class, 'opened_by');
    }

    public function closer()
    {
        return $this->belongsTo(User::class, 'closed_by');
    }
}
