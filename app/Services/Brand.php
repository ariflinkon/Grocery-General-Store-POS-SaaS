<?php

namespace App\Services;

use App\Models\Branding;
use Illuminate\Support\Facades\Cache;

/** The look of the product: name, logos and two colours. Read by the site, the apps and every e-mail, so a change shows everywhere without a deploy. */
class Brand
{
    /** @return array<string, mixed> */
    public static function tokens(): array
    {
        static $tokens;

        return $tokens ??= json_decode(file_get_contents(resource_path('shared/design-tokens.json')), true);
    }

    /** @return array{version: int, name_bn: string, name_en: string, logo_light: string, logo_dark: string, icon: string, primary: string, accent: string} */
    public function current(): array
    {
        return Cache::rememberForever(self::key(), fn () => $this->describe(Branding::query()->latest('id')->first()));
    }

    /** @return array<string, mixed> */
    public function describe(?Branding $row): array
    {
        $url = fn (?string $path, string $own) => $path === null ? asset("brand/$own") : asset("uploads/$path");

        return [
            'version' => $row->id ?? 0, 'name_bn' => $row->name_bn ?? config('pos.brand.name_bn'), 'name_en' => $row->name_en ?? config('pos.brand.name_en'),
            'logo_light' => $url($row?->logo_light, 'logo-light.svg'), 'logo_dark' => $url($row?->logo_dark, 'logo-dark.svg'), 'icon' => $url($row?->icon, 'icon.svg'),
            'primary' => $row->primary ?? self::tokens()['color']['primary'], 'accent' => $row->accent ?? self::tokens()['color']['accent'],
        ];
    }

    /** @return array<string, mixed> the look as geckox.net asks for it (docs/online-tools.md there, "A tool with a look of its own") */
    public function face(): array
    {
        $b = $this->current();
        $color = self::tokens()['color'];
        $picture = fn (string $url) => "$url?v={$b['version']}";

        return [
            'name' => $b['name_bn'], 'name_en' => $b['name_en'],
            // Mail programs show no SVG. Without a PNG the name is written instead.
            'pictures' => ['light' => $picture($b['logo_light']), 'dark' => $picture($b['logo_dark']), 'icon' => $picture($b['icon']), 'favicon' => $picture($b['icon']), 'mail' => str_ends_with($b['logo_light'], '.png') ? $picture($b['logo_light']) : null],
            'colours' => ['main' => $b['primary'], 'accent' => $b['accent'], 'deep' => $color['ink'], 'ground' => $color['bg'], 'ink' => $color['ink']],
        ];
    }

    /** Every save is a new row: the old look stays to go back to. */
    public function save(array $data, ?int $adminId, ?int $revertedFrom = null): Branding
    {
        $row = Branding::create($data + ['admin_id' => $adminId, 'reverted_from' => $revertedFrom]);
        Cache::forget(self::key());

        return $row;
    }

    /** @return array<string, mixed> what a first save starts from */
    public function base(): array
    {
        $row = Branding::query()->latest('id')->first();

        return $row?->only(['name_bn', 'name_en', 'logo_light', 'logo_dark', 'icon', 'primary', 'accent'])
            ?? ['logo_light' => null, 'logo_dark' => null, 'icon' => null] + collect($this->describe(null))->only(['name_bn', 'name_en', 'primary', 'accent'])->all();
    }

    /** Dark or light letters, whichever reads better on a colour (WCAG contrast), as in client/src/lib/brand.ts. */
    public static function lettersOn(string $hex): string
    {
        $ink = self::tokens()['color']['ink'];

        return 1.05 / (self::luminance($hex) + 0.05) >= (self::luminance($hex) + 0.05) / (self::luminance($ink) + 0.05) ? '#ffffff' : $ink;
    }

    private static function luminance(string $hex): float
    {
        $part = function (int $at) use ($hex) {
            $c = hexdec(substr($hex, $at, 2)) / 255;

            return $c <= 0.03928 ? $c / 12.92 : (($c + 0.055) / 1.055) ** 2.4;
        };

        return 0.2126 * $part(1) + 0.7152 * $part(3) + 0.0722 * $part(5);
    }

    /** The kept answer has whole addresses in it, so another domain needs another one. */
    private static function key(): string
    {
        return 'brand:'.md5((string) config('app.url'));
    }
}
