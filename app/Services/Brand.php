<?php

namespace App\Services;

use App\Models\Branding;
use Illuminate\Support\Facades\Cache;

/** The look of the product: names, titles, pictures, two colours and typefaces. Read by the site, the apps and every e-mail, so a change shows everywhere without a deploy. */
class Brand
{
    public const ROW = ['name_bn', 'name_en', 'logo_light', 'logo_dark', 'icon', 'primary', 'accent'];

    /** Kept in brandings.more. A title that is null follows the name, a picture that is null the one it is made from. */
    public const MORE = ['title_bn' => null, 'title_en' => null, 'favicon' => null, 'mail' => null, 'app' => null, 'font' => 'anek', 'font_en' => 'anek'];

    /** @return array{name_bn: string, name_en: string, primary: string, accent: string} what the product came with */
    public static function start(): array
    {
        $color = self::tokens()['color'];

        return ['name_bn' => config('pos.brand.name_bn'), 'name_en' => config('pos.brand.name_en'), 'primary' => $color['primary'], 'accent' => $color['accent']];
    }

    /** @return array<string, mixed> */
    public static function tokens(): array
    {
        static $tokens;

        return $tokens ??= json_decode(file_get_contents(resource_path('shared/design-tokens.json')), true);
    }

    /** @return array<string, mixed> */
    public function current(): array
    {
        return Cache::rememberForever(self::key(), fn () => $this->describe(Branding::query()->latest('id')->first()));
    }

    /** @return array<string, mixed> */
    public function describe(?Branding $row): array
    {
        $start = self::start();
        $is = array_filter($row?->only(self::ROW) ?? [], fn ($v) => $v !== null) + $start;
        $more = ($row->more ?? []) + self::MORE;
        $file = fn (?string $path) => $path === null ? null : asset("uploads/$path");
        $untouched = $is['name_bn'] === $start['name_bn'] && $is['primary'] === $start['primary'] && $is['accent'] === $start['accent'];
        // Without a picture of its own the product draws one from its name and colours.
        $own = fn (string $kind, string $file) => $untouched ? asset("brand/$file") : asset("brand-mark/$kind-".strtolower(substr($is['primary'], 1).'-'.substr($is['accent'], 1)).'-'.substr(md5($is['name_bn']), 0, 8).'.svg');
        $icon = $file($is['icon'] ?? null);

        return [
            'version' => $row->id ?? 0, 'name_bn' => $is['name_bn'], 'name_en' => $is['name_en'], 'title_bn' => $more['title_bn'] ?? $is['name_bn'], 'title_en' => $more['title_en'] ?? $is['name_en'],
            'logo_light' => $file($is['logo_light'] ?? null) ?? $own('light', 'logo-light.svg'), 'logo_dark' => $file($is['logo_dark'] ?? null) ?? $own('dark', 'logo-dark.svg'),
            'icon' => $icon ?? $own('icon', 'icon.svg'), 'favicon' => $file($more['favicon']) ?? $icon ?? $own('icon', 'icon.svg'), 'app' => $file($more['app']),
            // Mail programs show no SVG. Without a PNG the name is written instead.
            'mail' => $file($more['mail'] ?? (str_ends_with((string) ($is['logo_light'] ?? ''), '.png') ? $is['logo_light'] : null)),
            'primary' => $is['primary'], 'accent' => $is['accent'], 'letters' => Look::letters($more['font'], $more['font_en']),
        ];
    }

    /** @return array<string, mixed> the look as geckox.net asks for it (docs/online-tools.md there, "A tool with a look of its own") */
    public function face(): array
    {
        $b = $this->current();
        $color = self::tokens()['color'];
        $drawn = fn (string $url) => "$url?v={$b['version']}";

        return [
            'name' => $b['name_bn'], 'name_en' => $b['name_en'], 'title' => $b['title_bn'], 'title_en' => $b['title_en'],
            'pictures' => ['light' => $drawn($b['logo_light']), 'dark' => $drawn($b['logo_dark']), 'icon' => $drawn($b['icon']), 'favicon' => $drawn($b['favicon']), 'mail' => $b['mail'], 'app' => $b['app'], 'mark' => asset('brand-mark/icon-'.strtolower(substr($b['primary'], 1).'-'.substr($b['accent'], 1)).'.svg')],
            'colours' => ['main' => $b['primary'], 'accent' => $b['accent'], 'deep' => $color['ink'], 'ground' => $color['bg'], 'ink' => $color['ink']],
        ];
    }

    /** @return array<string, mixed> for the Branding page of geckox.net's admin: what is set, what can be chosen, and the look before */
    public function page(): array
    {
        [$row, $before] = [...Branding::query()->latest('id')->limit(2)->get()->all(), null, null];
        $b = $this->describe($row);
        $more = ($row->more ?? []) + self::MORE;
        $was = $row === null ? null : $this->describe($before);

        return ['title' => $more['title_bn'], 'title_en' => $more['title_en'], 'main' => $b['primary'], 'accent' => $b['accent'], 'themes' => Look::THEMES,
            'font' => $more['font'], 'fonts' => Look::names('font'), 'font_en' => $more['font_en'], 'fonts_en' => Look::names('font_en'), 'font_files' => ['bn' => Look::files('font'), 'en' => Look::files('font_en')],
            'mark' => asset('brand-mark').'/icon-{main}-{accent}.svg', 'before' => $was === null ? null : ['name' => $was['name_bn'], 'name_en' => $was['name_en']]] + $this->face();
    }

    /**
     * Changes what is given and keeps the rest.
     *
     * @param  array<string, mixed>  $data  keys of ROW and MORE; a picture is the path of a stored file, null takes it away
     */
    public function change(array $data, ?int $adminId): Branding
    {
        $row = $this->base();
        $was = $row;
        $row = array_intersect_key($data, array_flip(self::ROW)) + $row;
        [$row['primary'], $row['accent']] = [strtoupper($row['primary']), strtoupper($row['accent'])];
        $recoloured = [$row['primary'], $row['accent']] !== [$was['primary'], $was['accent']];
        $recoloured && Look::check($row['primary'], $row['accent']);
        // The PNG for phones was drawn from the icon or the colours before.
        $redrawn = $recoloured || array_key_exists('icon', $data) ? ['app' => null] : [];
        $row['more'] = array_intersect_key($data, self::MORE) + $redrawn + ($was['more'] ?? []) + self::MORE;

        return $this->save($row, $adminId);
    }

    /** Back to the look before the present one. Once more brings the present one back. */
    public function back(): bool
    {
        $last = Branding::query()->latest('id')->limit(2)->get();
        if ($last->isEmpty()) {
            return false;
        }
        $this->save($last->get(1)?->only([...self::ROW, 'more']) ?? self::start(), null, $last->get(1)->id ?? 0);

        return true;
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
        return Branding::query()->latest('id')->first()?->only([...self::ROW, 'more']) ?? self::start() + ['logo_light' => null, 'logo_dark' => null, 'icon' => null, 'more' => null];
    }

    /** Dark or light letters, whichever reads better on a colour (WCAG contrast), as in client/src/lib/brand.ts. */
    public static function lettersOn(string $hex): string
    {
        $ink = self::tokens()['color']['ink'];

        return Look::contrast($hex, '#ffffff') >= Look::contrast($hex, $ink) ? '#ffffff' : $ink;
    }

    /** The kept answer has whole addresses in it, so another domain needs another one. */
    private static function key(): string
    {
        return 'look:'.md5((string) config('app.url'));
    }
}
