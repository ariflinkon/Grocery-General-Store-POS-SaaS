<?php

namespace App\Http\Controllers\Shop;

use App\Domain\DomainError;
use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\Notice;
use App\Models\PushTarget;
use App\Models\User;
use App\Services\Push;
use App\Support\Tenant;
use Illuminate\Http\Request;

/** What the owner is told, on which devices, and the full list of who did what. */
class NoticeController extends Controller
{
    public function index(Push $push)
    {
        $user = Tenant::user();
        $notices = Notice::query()->latest('id')->limit(100)->get();

        return ['new' => Notice::query()->where('id', '>', $user->notices_seen)->count(), 'web_key' => $push->webKey(), 'app_push' => $push->appReady(), 'push' => PushTarget::query()->where(['user_id' => $user->id, 'device_id' => Tenant::device()->id])->exists(),
            'notices' => $notices->map(fn (Notice $n) => $n->only(['id', 'kind', 'title_bn', 'title_en', 'body_bn', 'body_en', 'link']) + ['at' => $n->created_at->toIso8601String(), 'new' => $n->id > $user->notices_seen])];
    }

    public function seen()
    {
        Tenant::user()->forceFill(['notices_seen' => (int) Notice::query()->max('id')])->save();

        return ['new' => 0];
    }

    /** This device wants push messages, or none any more. */
    public function push(Request $request)
    {
        $data = $request->validate(['kind' => 'nullable|in:web,app', 'address' => 'nullable|required_with:kind|string|max:2000', 'lang' => 'in:bn,en']);
        PushTarget::query()->where('device_id', Tenant::device()->id)->delete();
        if (isset($data['kind'])) {
            $this->checkAddress($data['kind'], $data['address']);
            $hash = hash('sha256', $data['address']);
            // The same browser may have belonged to another shop before.
            PushTarget::query()->withoutGlobalScopes()->where('hash', $hash)->delete();
            PushTarget::create(['user_id' => Tenant::user()->id, 'device_id' => Tenant::device()->id, 'kind' => $data['kind'], 'address' => $data['address'], 'hash' => $hash, 'lang' => $data['lang'] ?? 'bn']);
        }

        return ['push' => isset($data['kind'])];
    }

    /** The server will post to this address, so only the push services of the browsers are accepted. */
    private function checkAddress(string $kind, string $address): void
    {
        if ($kind === 'app') {
            return;
        }
        $a = json_decode($address, true);
        $url = parse_url((string) ($a['endpoint'] ?? ''));
        $known = preg_match('/(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)$/', $url['host'] ?? '') === 1;
        if (($url['scheme'] ?? '') !== 'https' || ! $known || isset($url['port']) || ! is_string($a['keys']['p256dh'] ?? null) || ! is_string($a['keys']['auth'] ?? null)) {
            throw new DomainError('push_unknown', 'এই ব্রাউজারে নোটিফিকেশন চালু করা গেল না।', 'Notifications could not be switched on in this browser.');
        }
    }

    public function audit(Request $request)
    {
        $data = $request->validate(['page' => 'nullable|integer|min:1', 'user' => 'nullable|integer', 'kind' => 'nullable|string|max:20|regex:/^[a-z]+$/']);
        $page = AuditLog::query()->where('shop_id', Tenant::id())->when($data['user'] ?? null, fn ($q, $id) => $q->where(['actor_type' => 'user', 'actor_id' => $id]))
            ->when($data['kind'] ?? null, fn ($q, $kind) => $q->where('action', 'like', "$kind%"))->latest('id')->simplePaginate(100);
        $names = User::query()->where('shop_id', Tenant::id())->pluck('name', 'id');

        return ['log' => $page->getCollection()->map(fn (AuditLog $l) => ['id' => $l->id, 'by' => match ($l->actor_type) {
            'user' => $names[$l->actor_id] ?? null, default => null
        }, 'system' => $l->actor_type !== 'user', 'action' => $l->action, 'subject' => $l->subject, 'meta' => $l->meta, 'at' => $l->created_at->toIso8601String()]), 'more' => $page->hasMorePages(), 'people' => $names->map(fn ($n, $id) => ['id' => $id, 'name' => $n])->values()];
    }
}
