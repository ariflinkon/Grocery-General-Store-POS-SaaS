<?php

namespace App\Models;

use App\Models\Concerns\BelongsToShop;
use Illuminate\Database\Eloquent\Model;

class Halkhata extends Model
{
    use BelongsToShop;

    protected $guarded = ['id'];

    protected $casts = ['held_on' => 'date:Y-m-d'];

    public function guests()
    {
        return $this->hasMany(HalkhataGuest::class);
    }
}
