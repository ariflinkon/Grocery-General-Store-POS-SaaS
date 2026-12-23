<?php

namespace App\Services;

/** Bangladeshi mobile numbers, kept as 8801XXXXXXXXX. */
class Phone
{
    public static function normalize(?string $raw): ?string
    {
        $digits = preg_replace('/\D/', '', strtr((string) $raw, array_combine(['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'], range(0, 9))));

        return preg_match('/^(?:00)?(?:88)?0?(1[3-9]\d{8})$/', $digits, $m) === 1 ? '880'.$m[1] : null;
    }
}
