<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Plan extends Model
{
    protected $guarded = ['id'];

    protected $casts = ['active' => 'boolean', 'limits' => 'array', 'features' => 'array', 'channels' => 'array'];

    /** null means no limit. */
    public function limit(string $key): ?int
    {
        return array_key_exists($key, $this->limits) ? $this->limits[$key] : 0;
    }

    public function has(string $feature): bool
    {
        return (bool) ($this->features[$feature] ?? false);
    }
}
