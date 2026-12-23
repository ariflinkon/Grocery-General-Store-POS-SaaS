<?php

namespace App\Domain;

use App\Support\Audit;
use App\Support\Tenant;
use DateTimeInterface;
use Illuminate\Support\Carbon;

/** Months whose accounts are done. Nothing dated on or before the lock may be added or changed. */
final class Period
{
    public static function check(DateTimeInterface $at): void
    {
        $lock = Tenant::shop()->locked_until?->format('Y-m-d');
        if ($lock !== null && Carbon::instance($at)->setTimezone('Asia/Dhaka')->toDateString() <= $lock) {
            throw new DomainError('period_locked', 'এই তারিখের হিসাব বন্ধ করা আছে। মালিক খুলে দিলে বদলানো যাবে।', 'The accounts of this date are locked. The owner can open them.', 423);
        }
    }

    public static function lock(?string $until): void
    {
        if ($until !== null && $until >= now('Asia/Dhaka')->toDateString()) {
            throw new DomainError('lock_past_only', 'আজকের আগের তারিখ পর্যন্ত বন্ধ করা যায়।', 'Only days before today can be locked.');
        }
        Audit::log('period.lock', $until ?? '-', ['before' => Tenant::shop()->locked_until?->format('Y-m-d')]);
        Tenant::shop()->update(['locked_until' => $until]);
    }
}
