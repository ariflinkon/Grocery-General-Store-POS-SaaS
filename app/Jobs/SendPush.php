<?php

namespace App\Jobs;

use App\Models\Notice;
use App\Models\PushTarget;
use App\Services\Push;
use Illuminate\Foundation\Bus\Dispatchable;

/** Runs after the answer has gone out, so nobody waits for it at the counter. */
class SendPush
{
    use Dispatchable;

    public function __construct(private int $shopId, private int $noticeId) {}

    public function handle(Push $push): void
    {
        // The shop of the request has been left by now, so the shop is named in every query.
        $notice = Notice::query()->withoutGlobalScopes()->where('shop_id', $this->shopId)->find($this->noticeId);
        $targets = PushTarget::query()->withoutGlobalScopes()->where('shop_id', $this->shopId)->whereHas('user', fn ($q) => $q->where(['active' => true, 'role' => 'owner', 'shop_id' => $this->shopId]))->get();
        if ($notice !== null && $targets->isNotEmpty()) {
            $push->send($targets, fn (PushTarget $t) => $t->lang === 'en' ? [$notice->title_en, $notice->body_en] : [$notice->title_bn, $notice->body_bn], $notice->link);
        }
    }
}
