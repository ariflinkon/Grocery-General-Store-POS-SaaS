<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Plan;
use App\Models\Shop;
use App\Models\SystemSetting;
use App\Services\Ai;
use App\Services\AutoMessages;
use App\Services\Channels;
use App\Services\Phone;
use App\Services\Providers\Providers;
use App\Services\Push;
use App\Services\Texts;
use App\Support\Audit;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/** Who carries the automatic messages, what they say, what they cost; and the keys of the other outside services. */
class MessagingController extends Controller
{
    public function __construct(private Providers $providers, private AutoMessages $messages) {}

    public function index()
    {
        return ['providers' => array_map($this->providers->describe(...), Channels::AUTO),
            'texts' => collect(Texts::all())->map(fn (string $text, string $kind) => ['kind' => $kind, 'text' => $text, 'vars' => Texts::KINDS[$kind], 'sms_parts' => Texts::smsParts($text)])->values()];
    }

    public function save(Request $request, string $channel)
    {
        $data = $request->validate(['driver' => 'required|string|max:40', 'config' => 'present|array', 'price_k' => 'required|integer|min:0|max:100000000']);
        $this->providers->save($channel, $data['driver'], $data['config'], $data['price_k']);

        return $this->index();
    }

    public function test(Request $request, string $channel)
    {
        $to = (string) $request->validate(['to' => ['required', 'string', 'max:190', ...($channel === 'email' ? ['email'] : [])]])['to'];
        if ($channel !== 'email' && ($to = Phone::normalize($to)) === null) {
            throw ValidationException::withMessages(['to' => 'Not a mobile number of Bangladesh.']);
        }
        $this->providers->test($channel, $to);

        return $this->index();
    }

    public function drop(string $channel)
    {
        $this->providers->drop($channel);
        $this->messages->dropWaiting($channel);

        return $this->index();
    }

    public function text(Request $request)
    {
        $data = $request->validate(['kind' => 'required|in:'.implode(',', array_keys(Texts::KINDS)), 'text' => 'nullable|string|max:600']);
        $own = SystemSetting::read('texts') ?? [];
        blank($data['text'] ?? null) ? $own = array_diff_key($own, [$data['kind'] => 1]) : $own[$data['kind']] = $data['text'];
        SystemSetting::put('texts', $own ?: null);
        Audit::log('texts.save', $data['kind']);

        return $this->index();
    }

    /** One row for every day, shop, package, channel and product. The page adds them up as the reader likes. */
    public function usage(Request $request)
    {
        $data = $request->validate(['from' => 'required|date_format:Y-m-d', 'to' => 'required|date_format:Y-m-d|after_or_equal:from']);
        $range = [Carbon::parse($data['from'], 'Asia/Dhaka')->utc(), Carbon::parse($data['to'], 'Asia/Dhaka')->endOfDay()->utc()];
        $day = DB::getDriverName() === 'sqlite' ? "substr(datetime(created_at, '+6 hours'), 1, 10)" : 'left(date_add(created_at, interval 6 hour), 10)';
        $sum = fn (string $when, string $what) => "sum(case when $when then $what else 0 end)";
        $rows = DB::table('channel_messages')->whereBetween('created_at', $range)->groupByRaw("$day, product_code, shop_id, plan_id, channel")
            ->selectRaw("$day as day, product_code as product, shop_id, plan_id, channel, {$sum("state = 'sent'", '1')} as sent, {$sum("state = 'sent'", 'parts')} as parts, {$sum("state = 'failed'", '1')} as failed, {$sum("state in ('over', 'dropped')", '1')} as stopped, {$sum("state = 'sent'", 'parts * price_k')} as cost_k")->orderBy('day')->get();
        $shops = Shop::query()->whereIn('id', $rows->pluck('shop_id'))->pluck('name', 'id');
        $plans = Plan::query()->pluck('name_bn', 'id');
        $limit = SystemSetting::read('message_cost');

        return [
            'rows' => $rows->map(fn ($r) => ['day' => $r->day, 'product' => $r->product, 'shop' => $shops[$r->shop_id] ?? '', 'plan' => $plans[$r->plan_id] ?? '', 'channel' => $r->channel, 'sent' => (int) $r->sent, 'parts' => (int) $r->parts, 'failed' => (int) $r->failed, 'stopped' => (int) $r->stopped, 'cost_k' => (int) $r->cost_k]),
            'internal' => DB::table('internal_messages')->whereBetween('created_at', $range)->groupBy('purpose', 'channel')->selectRaw("purpose, channel, {$sum("state = 'failed'", '1')} as failed, {$sum("state <> 'failed'", '1')} as sent")->get()->map(fn ($r) => ['purpose' => $r->purpose, 'channel' => $r->channel, 'sent' => (int) $r->sent, 'failed' => (int) $r->failed]),
            'shares' => DB::table('share_events')->join('shops', 'shops.id', '=', 'share_events.shop_id')->whereBetween('share_events.created_at', $range)->groupBy('shops.name', 'kind')->selectRaw('shops.name as shop, kind, count(*) as n')->orderByDesc('n')->get(),
            'month_cost' => $this->messages->monthCost(), 'limit' => $limit['limit'] ?? null,
        ];
    }

    public function limit(Request $request)
    {
        $limit = $request->validate(['limit' => 'nullable|integer|min:100|max:100000000000'])['limit'] ?? null;
        SystemSetting::put('message_cost', $limit === null ? null : ['limit' => (int) $limit]);
        Audit::log('messages.limit', (string) $limit);

        return ['limit' => $limit, 'month_cost' => $this->messages->monthCost()];
    }

    // ------------------------------------------------------------------ AI and push

    public function services(Push $push, Ai $ai)
    {
        return ['ai' => $ai->describe(), 'push' => ['app' => $push->appReady()]];
    }

    public function saveAi(Request $request, Push $push, Ai $ai)
    {
        $data = $request->validate(['on' => 'required|boolean', 'key' => 'nullable|string|max:300', 'daily' => 'required|integer|between:1,1000']);
        $ai->save($data['on'], $data['key'] ?? null, $data['daily']);
        Audit::log('ai.'.($data['on'] ? 'on' : 'off'));

        return $this->services($push, $ai);
    }

    public function saveFirebase(Request $request, Push $push, Ai $ai)
    {
        $raw = $request->validate(['account' => 'nullable|string|max:10000'])['account'] ?? null;
        $account = $raw === null ? null : json_decode($raw, true);
        if ($raw !== null && (! is_array($account) || ($account['type'] ?? '') !== 'service_account' || ! isset($account['project_id'], $account['client_email'], $account['private_key']) || openssl_pkey_get_private($account['private_key']) === false)) {
            throw ValidationException::withMessages(['account' => 'Not a service account key of Firebase.']);
        }
        SystemSetting::put('firebase', $account);
        Audit::log('firebase.'.($account === null ? 'drop' : 'save'));

        return $this->services($push, $ai);
    }
}
