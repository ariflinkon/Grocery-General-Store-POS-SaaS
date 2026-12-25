<?php

namespace App\Services;

use App\Domain\DomainError;

/** What Branding can choose from: ready pairs of colours, typefaces, and the product's own signs in any two colours. */
final class Look
{
    /** main: the bar, buttons and links. accent: the bag, highlights and the second button. */
    public const THEMES = [
        ['name' => 'Leaf and turmeric', 'main' => '#14573C', 'accent' => '#F0B323'], ['name' => 'Lake', 'main' => '#0F4C5C', 'accent' => '#F2A65A'],
        ['name' => 'Ink blue', 'main' => '#1F3A6E', 'accent' => '#F5C542'], ['name' => 'Aubergine', 'main' => '#4B2354', 'accent' => '#F2B84B'],
        ['name' => 'Brick', 'main' => '#8A3B1E', 'accent' => '#F4C95D'], ['name' => 'Tea', 'main' => '#5A3A22', 'accent' => '#E8B96A'],
        ['name' => 'Forest and lime', 'main' => '#1E4620', 'accent' => '#C5D86D'], ['name' => 'Charcoal', 'main' => '#2B3038', 'accent' => '#FFB238'],
    ];

    /** Name for the admin, family, file in public/fonts. "anek" is built in. */
    public const FONTS = [
        'font' => ['anek' => ['Anek Bangla', 'Anek Bangla', 'anek-bangla-bengali'], 'noto' => ['Noto Sans Bengali', 'Noto Sans Bengali Brand', 'noto-sans-bengali-bengali'], 'baloo' => ['Baloo Da 2', 'Baloo Da 2', 'baloo-da-2-bengali'], 'serif' => ['Noto Serif Bengali', 'Noto Serif Bengali', 'noto-serif-bengali-bengali']],
        'font_en' => ['anek' => ['Anek', 'Anek Latin', 'anek-bangla-latin'], 'inter' => ['Inter', 'Inter', 'inter-latin'], 'source' => ['Source Sans 3', 'Source Sans 3', 'source-sans-3-latin'], 'atkinson' => ['Atkinson Hyperlegible Next', 'Atkinson Hyperlegible Next', 'atkinson-hyperlegible-next-latin']],
    ];

    private const RANGES = ['font' => 'U+0951-0952,U+0964-0965,U+0980-09FE,U+200C-200D,U+20B9,U+25CC', 'font_en' => 'U+0000-00FF,U+2010-2027,U+2030-205E,U+2190-2193,U+2212'];

    /** Refuses colours in which something cannot be read. */
    public static function check(string $main, string $accent): void
    {
        if (self::contrast($main, Brand::tokens()['color']['bg']) < 4.5) {
            throw new DomainError('colour_unreadable', 'প্রধান রংটি বেশি হালকা, এই রঙের লেখা পড়া যাবে না। আরও গাঢ় রং দিন।', 'The main colour is too light: links in it and white letters on it cannot be read. Choose a darker one.');
        }
        if (self::contrast($main, $accent) < 2) {
            throw new DomainError('colours_too_close', 'দুটি রং খুব কাছাকাছি, আলাদা বোঝা যাবে না। একটি বদলান।', 'The two colours are too close to tell apart. Choose a lighter supporting colour.');
        }
        if (self::contrast($accent, Brand::lettersOn($accent)) < 4.5) {
            throw new DomainError('colour_unreadable', 'দ্বিতীয় রঙের উপর লেখা পড়া যাবে না। আরও হালকা বা গাঢ় রং দিন।', 'Neither dark nor white letters can be read on this supporting colour. Choose a lighter one.');
        }
    }

    /** As WCAG counts it: from 1 to 21, and words need 4.5. */
    public static function contrast(string $a, string $b): float
    {
        $light = function (string $hex): float {
            [$r, $g, $b] = array_map(fn (string $p): float => ($c = hexdec($p) / 255) <= 0.03928 ? $c / 12.92 : (($c + 0.055) / 1.055) ** 2.4, str_split(ltrim($hex, '#'), 2));

            return 0.2126 * $r + 0.7152 * $g + 0.0722 * $b;
        };
        [$x, $y] = [$light($a), $light($b)];

        return (max($x, $y) + 0.05) / (min($x, $y) + 0.05);
    }

    /** @return list<array{family: string, url: string, range: string}> what a page loads before the built-in typeface; nothing while nothing was chosen */
    public static function letters(string $font, string $fontEn): array
    {
        $all = [];
        foreach (['font_en' => $fontEn, 'font' => $font] as $key => $chosen) {
            [, $family, $file] = self::FONTS[$key][$chosen] ?? self::FONTS[$key]['anek'];
            $all[] = ['family' => $family, 'url' => self::file($file), 'range' => self::RANGES[$key]];
        }

        return [$font, $fontEn] === ['anek', 'anek'] ? [] : $all;
    }

    /** @return array<string, string> */
    public static function names(string $key): array
    {
        return array_map(fn (array $f): string => $f[0], self::FONTS[$key]);
    }

    /** @return array<string, string> */
    public static function files(string $key): array
    {
        return array_map(fn (array $f): string => self::file($f[2]), self::FONTS[$key]);
    }

    /** The product's own icon or logo in two colours. A logo carries the name of Branding, drawn as letters once it is another one. */
    public static function mark(string $kind, string $main, string $accent): string
    {
        $start = Brand::start();
        $svg = (string) file_get_contents(public_path($kind === 'icon' ? 'brand/icon.svg' : "brand/logo-$kind.svg"));
        $name = app(Brand::class)->current()['name_bn'];
        if ($kind !== 'icon' && $name !== $start['name_bn']) {
            preg_match_all('/<path[^>]*>/', $svg, $paths);
            $ink = $kind === 'dark' ? '#ffffff' : $start['primary'];
            $svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '.(92 + 16 * mb_strlen($name)).' 64" role="img">'.implode('', array_slice($paths[0], 0, 2))
                .'<text x="76" y="42" font-family="\'Anek Bangla\',\'Noto Sans Bengali\',\'Hind Siliguri\',\'Nirmala UI\',sans-serif" font-size="28" font-weight="700" fill="'.$ink.'">'.e($name).'</text></svg>';
        }

        return str_ireplace([$start['primary'], $start['accent']], [$main, $accent], $svg);
    }

    private static function file(string $name): string
    {
        return asset("fonts/$name-wght-normal.woff2");
    }
}
