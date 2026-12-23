<?php

namespace App\Models;

use App\Models\Concerns\BelongsToShop;
use Illuminate\Database\Eloquent\Model;

class Sale extends Model
{
    use BelongsToShop;

    protected $guarded = ['id'];

    protected $casts = ['flags' => 'array', 'sold_at' => 'datetime', 'voided_at' => 'datetime', 'link_revoked' => 'boolean'];

    public function items()
    {
        return $this->hasMany(SaleItem::class);
    }

    public function payments()
    {
        return $this->hasMany(SalePayment::class);
    }

    public function returns()
    {
        return $this->hasMany(SaleReturn::class);
    }

    public function customer()
    {
        return $this->belongsTo(Customer::class);
    }

    public function user()
    {
        return $this->belongsTo(User::class);
    }
}
