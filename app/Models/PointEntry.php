<?php

namespace App\Models;

use App\Models\Concerns\AppendOnly;
use App\Models\Concerns\BelongsToShop;
use Illuminate\Database\Eloquent\Model;

class PointEntry extends Model
{
    use AppendOnly, BelongsToShop;

    protected $guarded = ['id'];
}
