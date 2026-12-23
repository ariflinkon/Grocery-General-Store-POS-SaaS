<?php

namespace App\Models\Concerns;

use LogicException;

/** A ledger row is written once. A mistake is corrected by a new row that reverses it. */
trait AppendOnly
{
    public static function bootAppendOnly(): void
    {
        static::updating(fn ($m) => throw new LogicException(class_basename($m).' is append-only.'));
        static::deleting(fn ($m) => throw new LogicException(class_basename($m).' is append-only.'));
    }

    public function getUpdatedAtColumn(): ?string
    {
        return null;
    }
}
