<?php

namespace App\Models;

use App\Models\Concerns\AppendOnly;
use App\Models\Concerns\BelongsToShop;
use Illuminate\Database\Eloquent\Model;

class PayEntry extends Model
{
    use AppendOnly, BelongsToShop;

    protected $guarded = ['id'];
}
