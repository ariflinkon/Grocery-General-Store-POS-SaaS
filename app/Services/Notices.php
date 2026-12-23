<?php

namespace App\Services;

use App\Jobs\SendPush;
use App\Models\Notice;
use App\Models\Shop;
use App\Support\Tenant;
use Illuminate\Support\Facades\DB;

/** What the owner is told, inside the app and as a push message. Never by WhatsApp, SMS or e-mail. */
class Notices
{
    /** Kinds the owner can switch off, in the order of the settings page. */
    public const KINDS = ['summary', 'cash', 'void', 'discount', 'price', 'stock', 'low'];

    /** Not for what the owner did: nobody needs to be told of their own work. */
    public function byStaff(string $kind, array $title, array $body, ?string $link = null): void
    {
        Tenant::user()->role === 'owner' || $this->tell(Tenant::shop(), $kind, $title, $body, $link);
    }

    /**
     * @param  array{0: string, 1: string}  $title  Bangla, English
     * @param  array{0: string, 1: string}  $body
     */
    public function tell(Shop $shop, string $kind, array $title, array $body, ?string $link = null, ?string $once = null): void
    {
        if (in_array($kind, (array) $shop->setting('mute'), true) || ($once !== null && Notice::query()->where('once', $once)->exists())) {
            return;
        }
        $notice = Notice::create(['kind' => $kind, 'once' => $once, 'title_bn' => mb_substr($title[0], 0, 160), 'title_en' => mb_substr($title[1], 0, 160), 'body_bn' => $body[0], 'body_en' => $body[1], 'link' => $link]);
        DB::afterCommit(fn () => SendPush::dispatchAfterResponse($shop->id, $notice->id));
    }
}
