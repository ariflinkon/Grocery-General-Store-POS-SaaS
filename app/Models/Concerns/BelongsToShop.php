<?php

namespace App\Models\Concerns;

use App\Support\Tenant;
use Illuminate\Database\Eloquent\Builder;
use LogicException;

/** Every query is limited to the shop of the request, and every new row gets it. Without a shop the query fails instead of showing everything. */
trait BelongsToShop
{
    public static function bootBelongsToShop(): void
    {
        static::addGlobalScope('shop', fn (Builder $q) => $q->where($q->getModel()->qualifyColumn('shop_id'), Tenant::id()));
        static::creating(function ($model) {
            $model->shop_id ??= Tenant::id();
            if ((int) $model->shop_id !== Tenant::id()) {
                throw new LogicException('A row of another shop cannot be written.');
            }
        });
    }
}
