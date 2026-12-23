<?php

namespace App\Support;

use Carbon\CarbonInterface;

/** Numbers and dates for the pages the server draws. The apps have the same rules in client/src/domain/format.ts. */
class Show
{
    private const BN = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

    private const MONTHS = ['জানু', 'ফেব', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্ট', 'অক্টো', 'নভে', 'ডিসে'];

    public const METHODS = ['cash' => ['নগদ টাকা', 'Cash'], 'bkash' => ['বিকাশ', 'bKash'], 'nagad' => ['নগদ অ্যাপ', 'Nagad'], 'rocket' => ['রকেট', 'Rocket'], 'card' => ['কার্ড', 'Card'], 'due' => ['বাকি', 'Due'], 'exchange' => ['বদলের জমা', 'Exchange'], 'points' => ['পয়েন্ট', 'Points'], 'cod' => ['ডেলিভারিতে', 'On delivery']];

    public function __construct(private bool $bangla = true) {}

    /** @return array{0: string, 1: string} the same text in Bangla and in English */
    public static function pair(callable $text): array
    {
        return [$text(new self), $text(new self(false))];
    }

    public function t(string $bn, ?string $en): string
    {
        return $this->bangla ? $bn : ($en ?: $bn);
    }

    public function digits(int|string $s): string
    {
        return $this->bangla ? str_replace(range('0', '9'), self::BN, (string) $s) : (string) $s;
    }

    public function taka(int $paisa): string
    {
        $abs = abs($paisa);
        $whole = (string) intdiv($abs, 100);
        if (strlen($whole) > 3) {
            $whole = preg_replace('/\B(?=(\d\d)+(?!\d))/', ',', substr($whole, 0, -3)).','.substr($whole, -3);
        }

        return ($paisa < 0 ? '−' : '').'৳'.$this->digits($whole.($abs % 100 ? '.'.str_pad((string) ($abs % 100), 2, '0', STR_PAD_LEFT) : ''));
    }

    public function qty(object $item): string
    {
        if ($item->base !== 'pc' && ($item->factor === 1000 || $item->qty % $item->factor !== 0)) {
            $big = $item->qty >= 1000;
            $names = ['g' => ['গ্রাম', 'g', 'কেজি', 'kg'], 'ml' => ['মিলি', 'ml', 'লিটার', 'l']][$item->base];
            $number = $big ? intdiv($item->qty, 1000).rtrim('.'.str_pad((string) ($item->qty % 1000), 3, '0', STR_PAD_LEFT), '0.') : (string) $item->qty;

            return $this->digits($number).' '.$this->t($names[$big ? 2 : 0], $names[$big ? 3 : 1]);
        }
        $unit = $this->t($item->unit_bn, $item->unit_en);

        return $item->qty % $item->factor === 0 ? $this->digits(intdiv($item->qty, $item->factor)).(preg_match('/^[\d০-৯]/u', $unit) ? ' × ' : ' ').$unit : $this->digits($item->qty).' '.$this->t('পিস', 'pc');
    }

    /** Kilograms, litres or pieces, with a sign when it is negative. */
    public function amount(int $qty, string $base): string
    {
        [$n, $sign] = [abs($qty), $qty < 0 ? '−' : ''];
        if ($base === 'pc') {
            return $sign.$this->digits($n).$this->t(' পিস', ' pc');
        }
        $small = $n < 1000;

        return $sign.$this->digits($small ? $n : rtrim(rtrim(intdiv($n, 1000).'.'.str_pad((string) ($n % 1000), 3, '0', STR_PAD_LEFT), '0'), '.')).' '
            .($base === 'g' ? $this->t($small ? 'গ্রাম' : 'কেজি', $small ? 'g' : 'kg') : $this->t($small ? 'মিলি' : 'লিটার', $small ? 'ml' : 'l'));
    }

    /** "2026-12" as ডিসে ২০২৬. */
    public function month(string $ym): string
    {
        [$y, $m] = explode('-', $ym);

        return $this->bangla ? self::MONTHS[$m - 1].' '.$this->digits($y) : date('M Y', mktime(0, 0, 0, (int) $m, 1, (int) $y));
    }

    public function day(CarbonInterface $at): string
    {
        $at = $at->copy()->setTimezone('Asia/Dhaka');

        return $this->bangla ? $this->digits($at->format('j')).' '.self::MONTHS[$at->month - 1] : $at->format('j M');
    }

    public function when(CarbonInterface $at): string
    {
        $at = $at->copy()->setTimezone('Asia/Dhaka');

        if (! $this->bangla) {
            return $at->format('j M Y, g:i A');
        }
        $part = match (true) {
            $at->hour < 4, $at->hour >= 20 => 'রাত', $at->hour < 6 => 'ভোর', $at->hour < 12 => 'সকাল', $at->hour < 15 => 'দুপুর', $at->hour < 18 => 'বিকাল', default => 'সন্ধ্যা',
        };

        return $this->digits($at->format('j ')).self::MONTHS[$at->month - 1].$this->digits($at->format(' Y, ')).$part.' '.$this->digits($at->format('g:i'));
    }

    public function phone(?string $phone): string
    {
        return $this->digits(preg_replace('/^880/', '0', (string) $phone));
    }
}
