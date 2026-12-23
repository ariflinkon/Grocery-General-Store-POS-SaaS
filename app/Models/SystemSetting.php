<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** One value of the whole installation, set by the super administrator or made by the server. */
class SystemSetting extends Model
{
    protected $primaryKey = 'key';

    public $incrementing = false;

    protected $keyType = 'string';

    protected $guarded = [];

    protected $casts = ['value' => 'encrypted:array'];

    public static function read(string $key): ?array
    {
        return self::query()->find($key)?->value;
    }

    public static function put(string $key, ?array $value): void
    {
        $value === null ? self::query()->whereKey($key)->delete() : self::query()->updateOrCreate(['key' => $key], ['value' => $value]);
    }
}
