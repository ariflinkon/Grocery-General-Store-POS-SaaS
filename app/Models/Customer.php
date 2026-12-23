<?php

namespace App\Models;

use App\Models\Concerns\BelongsToShop;
use Illuminate\Database\Eloquent\Model;

class Customer extends Model
{
    use BelongsToShop;

    protected $guarded = ['id'];

    protected $casts = ['due_date' => 'date:Y-m-d', 'reminded_at' => 'datetime', 'member_until' => 'date:Y-m-d', 'no_messages' => 'boolean'];

    public function member(): bool
    {
        return $this->member_no !== null && ($this->member_until === null || $this->member_until->format('Y-m-d') >= now('Asia/Dhaka')->toDateString());
    }

    public function entries()
    {
        return $this->hasMany(DueEntry::class);
    }
}
