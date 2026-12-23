<?php

namespace App\Services;

use App\Domain\DomainError;
use App\Models\Admin;
use App\Models\ChannelProduct;
use App\Models\ChannelProvider;
use App\Models\ChannelSwitch;
use App\Models\ChannelSwitchLog;
use App\Models\Shop;
use Illuminate\Support\Facades\DB;

/**
 * Which ways of sending exist, and for whom. The share button only opens the shopkeeper's own WhatsApp. The automatic channels
 * are off at the start, and as long as one is off no shop learns that it exists.
 */
class Channels
{
    public const SHARE = 'whatsapp_share';

    public const AUTO = ['whatsapp_auto', 'sms', 'email'];

    public const ALL = [self::SHARE, ...self::AUTO];

    public const MASTER = '*';

    public function on(string $product, string $channel): bool
    {
        return ChannelSwitch::query()->where('channel', $channel)->whereIn('product_code', [self::MASTER, $product])->where('enabled', true)->count() === 2;
    }

    public function shareOn(): bool
    {
        return $this->on(config('pos.product_code'), self::SHARE);
    }

    /** All of it must hold: master on, product on, a provider that sent a test message, and the shop's package allows it. */
    public function allowed(Shop $shop, string $channel): bool
    {
        return in_array($channel, self::AUTO, true) && $this->ready($channel) && $this->on(config('pos.product_code'), $channel)
            && $shop->writable() && ($shop->plan?->channels[$channel]['allowed'] ?? false) && ($shop->plan->channels[$channel]['quota'] ?? 0) > 0;
    }

    /** Whether an official provider is set up and a test message went out through it. */
    public function ready(string $channel): bool
    {
        return $channel === self::SHARE || ChannelProvider::query()->where('channel', $channel)->whereNotNull('tested_at')->exists();
    }

    public function set(Admin $admin, string $product, string $channel, bool $enabled): void
    {
        if (! in_array($channel, self::ALL, true) || ($product !== self::MASTER && ! ChannelProduct::query()->where('code', $product)->exists())) {
            throw new DomainError('channel_unknown', 'এই চ্যানেল বা প্রোডাক্ট নেই।', 'There is no such channel or product.', 404);
        }
        if ($enabled && ! $this->ready($channel)) {
            throw new DomainError('channel_not_ready', 'সেটআপ প্রয়োজন: আগে অফিসিয়াল সার্ভিস যুক্ত করে টেস্ট মেসেজ পাঠাতে হবে।', 'Setup needed: connect an official provider and send a test message first.');
        }
        DB::transaction(function () use ($admin, $product, $channel, $enabled) {
            ChannelSwitch::query()->updateOrCreate(['product_code' => $product, 'channel' => $channel], ['enabled' => $enabled]);
            $enabled || app(AutoMessages::class)->dropWaiting($channel);
            ChannelSwitchLog::create(['admin_id' => $admin->id, 'product_code' => $product, 'channel' => $channel, 'enabled' => $enabled]);
        });
    }

    /** @return array<string, mixed> the table of the admin page */
    public function table(): array
    {
        $on = ChannelSwitch::query()->get()->mapWithKeys(fn (ChannelSwitch $s) => ["$s->product_code|$s->channel" => $s->enabled]);
        $row = fn (string $code) => collect(self::ALL)->mapWithKeys(fn (string $c) => [$c => (bool) ($on["$code|$c"] ?? false)]);

        return [
            'channels' => array_map(fn (string $c) => ['key' => $c, 'ready' => $this->ready($c)], self::ALL),
            'master' => $row(self::MASTER),
            'products' => ChannelProduct::query()->orderBy('id')->get()->map(fn (ChannelProduct $p) => ['code' => $p->code, 'name_bn' => $p->name_bn, 'name_en' => $p->name_en, 'on' => $row($p->code)]),
        ];
    }
}
