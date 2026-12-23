<?php

namespace App\Support;

use App\Models\Admin;
use App\Models\AuditLog;
use Illuminate\Support\Facades\Auth;

final class Audit
{
    public static function log(string $action, ?string $subject = null, array $meta = [], ?int $shopId = null): void
    {
        $actor = Tenant::idOrNull() !== null ? Tenant::user() : Auth::user();
        AuditLog::create(['shop_id' => $shopId ?? Tenant::idOrNull(), 'actor_type' => $actor === null ? 'system' : ($actor instanceof Admin ? 'admin' : 'user'), 'actor_id' => $actor?->id, 'action' => $action, 'subject' => $subject, 'meta' => $meta ?: null]);
    }
}
