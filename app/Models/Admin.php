<?php

namespace App\Models;

use Illuminate\Foundation\Auth\User as Authenticatable;
use Laravel\Sanctum\HasApiTokens;

/** A super administrator of the product. Separate from shop people, so no shop role can ever become one. */
class Admin extends Authenticatable
{
    use HasApiTokens;

    protected $guarded = ['id'];

    protected $hidden = ['password'];

    protected $casts = ['password' => 'hashed', 'active' => 'boolean'];
}
