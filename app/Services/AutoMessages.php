<?php

namespace App\Services;

use App\Domain\Dues;
use App\Mail\PlainMail;
use App\Models\Admin;
use App\Models\ChannelMessage;
use App\Models\ChannelProvider;
use App\Models\Customer;
use App\Models\MessageRule;
use App\Models\Sale;
use App\Models\Shop;
use App\Models\SystemSetting;
use App\Models\User;
use App\Services\Providers\Providers;
use App\Services\Providers\SendFailed;
use App\Support\Show;
use App\Support\Tenant;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Throwable;

/**
 * A shop's messages that go out on their own. While a channel is off nothing is written down, so switching it on later never
 * sends old messages. A sale never waits for a message and never fails because of one.
 */
class AutoMessages
{
    /** Kinds that go out by a rule of the owner. An offer goes when the owner sends it. */
    public const RULES = ['receipt', 'due', 'statement', 'summary'];

    public const TRIES = 3;

    /** Customers are not disturbed at night: from 9 in the morning to 9 in the evening in Dhaka. A receipt follows its bill. */
    private const DAY = [9, 21];

    private const AT_ONCE = ['receipt', 'summary'];

    /** Nobody wants yesterday's reminder: what could not go in this time is dropped. */
    private const KEEP_HOURS = 20;

    public function __construct(private Channels $channels, private Providers $providers, private Dues $dues) {}

    /** @return list<string> the channels this shop may use now; empty means the shop must not learn that they exist */
    public function open(Shop $shop): array
    {
        return array_values(array_filter(Channels::AUTO, fn (string $c) => $this->channels->allowed($shop, $c)));
    }

    /** @return Collection<string, MessageRule> */
    public function rules(): Collection
    {
        return MessageRule::query()->get()->keyBy('kind');
    }

    public function used(int $shopId, string $channel, ?Carbon $month = null): int
    {
        $from = ($month ?? now('Asia/Dhaka'))->copy()->startOfMonth();

        return (int) ChannelMessage::query()->withoutGlobalScope('shop')->where(['shop_id' => $shopId, 'channel' => $channel])->whereIn('state', ['queued', 'sending', 'sent'])
            ->whereBetween('created_at', [$from->copy()->utc(), $from->copy()->endOfMonth()->utc()])->sum('parts');
    }

    // ------------------------------------------------------------------ occasions

    public function afterSale(Sale $sale): void
    {
        $this->quietly(function () use ($sale) {
            if ($sale->customer_id === null || $sale->sold_at->lt(now()->subHours(12)) || $this->open(Tenant::shop()) === [] || ! ($rule = $this->rules()['receipt'] ?? null) || $rule->channel === null) {
                return;
            }
            $this->receipt($sale, $rule->channel, null);
        });
    }

    public function receipt(Sale $sale, string $channel, ?User $by, ?string $once = null): ?ChannelMessage
    {
        return $sale->customer === null ? null : $this->toCustomer($sale->customer, 'receipt', $channel, ['total' => $this->show()->taka($sale->total), 'due' => $this->show()->taka(max(0, $this->dues->owed($sale->customer_id))), 'link' => url("r/$sale->public_token")], $once ?? "receipt:$sale->id", $by);
    }

    public function reminder(Customer $c, string $channel, ?User $by, ?string $once = null): ?ChannelMessage
    {
        $due = $this->dues->owed($c->id);
        $made = $due <= 0 ? null : $this->toCustomer($c, 'due', $channel, ['due' => $this->show()->taka($due), 'link' => $this->book($c)], $once ?? "due:$c->id:".now('Asia/Dhaka')->toDateString(), $by);
        $made?->state === 'queued' && $c->update(['reminded_at' => now()]);

        return $made;
    }

    public function statement(Customer $c, string $month, string $channel, ?User $by, ?string $once = null): ?ChannelMessage
    {
        return $this->toCustomer($c, 'statement', $channel, ['month' => $this->show()->month($month), 'due' => $this->show()->taka(max(0, $this->dues->owed($c->id))), 'link' => $this->book($c)."?month=$month"], $once ?? "statement:$c->id:$month", $by);
    }

    /** @return int how many customers it goes to */
    public function offer(string $uuid, string $text, string $channel, User $by): int
    {
        return Customer::query()->where('no_messages', false)->whereNotNull($channel === 'email' ? 'email' : 'phone')->get()
            ->filter(fn (Customer $c) => $this->toCustomer($c, 'offer', $channel, ['text' => $text], "offer:$uuid:$c->id", $by)?->state === 'queued')->count();
    }

    public function summary(Shop $shop, string $text, string $day): void
    {
        $this->quietly(function () use ($shop, $text, $day) {
            $rule = $this->rules()['summary'] ?? null;
            $owner = Tenant::user();
            if ($rule?->channel !== null && ($to = $rule->channel === 'email' ? $owner->email : $owner->phone) !== null) {
                $this->add($shop, 'summary', $rule->channel, $to, ['shop' => $shop->name, 'text' => $text], "summary:$day");
            }
        });
    }

    /** Reminders and monthly bills whose hour has come. */
    public function plan(Carbon $now): void
    {
        foreach (Shop::query()->with('plan')->whereIn('id', MessageRule::query()->withoutGlobalScope('shop')->whereIn('kind', ['due', 'statement'])->whereNotNull('channel')->select('shop_id'))->lazyById() as $shop) {
            $owner = $shop->users()->where(['role' => 'owner', 'active' => true])->first();
            $owner !== null && $this->open($shop) !== [] && Tenant::run($shop, $owner, fn () => $this->quietly(function () use ($now) {
                $rules = $this->rules();
                $due = $rules['due'] ?? null;
                if ($due?->channel !== null && $due->hour === $now->hour) {
                    Customer::query()->where('no_messages', false)->where('due_date', '<=', $now->toDateString())->where(fn ($q) => $q->whereNull('reminded_at')->orWhere('reminded_at', '<=', $now->copy()->subDays($due->every)->addHour()->utc()))
                        ->get()->each(fn (Customer $c) => $this->reminder($c, $due->channel, null));
                }
                $bill = $rules['statement'] ?? null;
                if ($bill?->channel !== null && $bill->hour === $now->hour && $bill->day === $now->day) {
                    $month = $now->copy()->startOfMonth()->subMonth()->format('Y-m');
                    $ids = $this->dues->ages()->keys();
                    Customer::query()->whereIn('id', $ids)->where('no_messages', false)->get()->each(fn (Customer $c) => $this->statement($c, $month, $bill->channel, null));
                }
            }));
        }
    }

    // ------------------------------------------------------------------ writing down

    private function toCustomer(Customer $c, string $kind, string $channel, array $vars, string $once, ?User $by): ?ChannelMessage
    {
        $to = $channel === 'email' ? $c->email : Phone::normalize($c->phone);

        return $c->no_messages || $to === null ? null : $this->add(Tenant::shop(), $kind, $channel, $to, ['name' => $c->name, 'shop' => Tenant::shop()->name] + $vars, $once, $c, $by);
    }

    /** Null when the channel is not open to this shop or this very message exists already. */
    private function add(Shop $shop, string $kind, string $channel, string $to, array $vars, string $once, ?Customer $customer = null, ?User $by = null): ?ChannelMessage
    {
        if (! $this->channels->allowed($shop, $channel)) {
            return null;
        }
        $parts = $channel === 'sms' ? Texts::smsParts(Texts::make($kind, $vars)['text']) : 1;
        try {
            return DB::transaction(function () use ($shop, $kind, $channel, $to, $vars, $once, $customer, $by, $parts) {
                Shop::query()->whereKey($shop->id)->lockForUpdate()->first();   // one at a time, so that the quota holds
                $over = $this->used($shop->id, $channel) + $parts > $shop->plan->channels[$channel]['quota'];

                return ChannelMessage::create(['plan_id' => $shop->plan_id, 'user_id' => $by?->id, 'customer_id' => $customer?->id, 'product_code' => config('pos.product_code'), 'kind' => $kind, 'channel' => $channel, 'to' => $to, 'vars' => $vars,
                    'once' => $once, 'parts' => $parts, 'price_k' => (int) ChannelProvider::query()->where('channel', $channel)->value('price_k'), 'state' => $over ? 'over' : 'queued', 'next_at' => $over ? null : $this->daytime($kind, now())]);
            });
        } catch (UniqueConstraintViolationException) {
            return null;
        }
    }

    private function daytime(string $kind, Carbon $at): Carbon
    {
        $local = $at->copy()->setTimezone('Asia/Dhaka');
        if (in_array($kind, self::AT_ONCE, true) || ($local->hour >= self::DAY[0] && $local->hour < self::DAY[1])) {
            return $at->copy();
        }

        return ($local->hour >= self::DAY[1] ? $local->addDay() : $local)->setTime(self::DAY[0], 0)->utc();
    }

    // ------------------------------------------------------------------ sending

    /** Sends what is due. Runs every minute; two runs at once never take the same message. */
    public function work(int $limit = 200): int
    {
        $all = fn () => ChannelMessage::query()->withoutGlobalScope('shop');
        // The server stopped while sending: whether it went out is not known, so it is not sent again.
        $all()->where('state', 'sending')->where('updated_at', '<', now()->subMinutes(10))->update(['state' => 'failed', 'reason' => 'interrupted']);
        $done = 0;
        foreach ($all()->where('state', 'queued')->where('next_at', '<=', now())->orderBy('next_at')->orderBy('id')->limit($limit)->get() as $m) {
            if ($all()->whereKey($m->id)->where('state', 'queued')->update(['state' => 'sending', 'attempts' => $m->attempts + 1, 'updated_at' => now()]) === 1) {
                $done += (int) $this->sendOne($m->refresh());
            }
        }
        $this->watchCost();

        return $done;
    }

    private function sendOne(ChannelMessage $m): bool
    {
        $shop = Shop::query()->with('plan')->findOrFail($m->shop_id);
        $end = fn (string $state, ?string $reason = null, array $more = []) => $m->fill(['state' => $state, 'reason' => $reason] + $more)->save();
        $stopped = $m->customer_id !== null && Customer::query()->withoutGlobalScope('shop')->whereKey($m->customer_id)->value('no_messages');
        if ($stopped || ! $this->channels->allowed($shop, $m->channel) || $m->created_at->lt(now()->subHours(self::KEEP_HOURS))) {
            $end('dropped', $stopped ? 'unwanted' : 'closed');

            return false;
        }
        $when = $this->daytime($m->kind, now());
        if ($when->isFuture()) {
            $end('queued', $m->reason, ['next_at' => $when, 'attempts' => $m->attempts - 1]);

            return false;
        }
        try {
            $ref = $this->providers->for($m->channel)->send($m->to, Texts::make($m->kind, $m->vars));
            $end('sent', null, ['sent_at' => now(), 'provider_ref' => $ref]);

            return true;
        } catch (SendFailed $e) {
            $e->again && $m->attempts < self::TRIES ? $end('queued', $e->getMessage(), ['next_at' => now()->addMinutes(5 ** $m->attempts)]) : $end('failed', $e->getMessage());
        } catch (Throwable $e) {
            Log::error('A message was not sent: '.$e::class);
            $end('failed', class_basename($e));
        }

        return false;
    }

    /** Off means off at once: what still waits is thrown away and does not come back when the channel is on again. */
    public function dropWaiting(string $channel): void
    {
        ChannelMessage::query()->withoutGlobalScope('shop')->where(['channel' => $channel, 'state' => 'queued'])->update(['state' => 'dropped', 'reason' => 'closed']);
    }

    // ------------------------------------------------------------------ cost

    /** Paisa this month in Dhaka. */
    public function monthCost(): int
    {
        return intdiv((int) ChannelMessage::query()->withoutGlobalScope('shop')->where('state', 'sent')->where('sent_at', '>=', now('Asia/Dhaka')->startOfMonth()->utc())->sum(DB::raw('parts * price_k')) + 500, 1000);
    }

    private function watchCost(): void
    {
        $limit = SystemSetting::read('message_cost');
        $month = now('Asia/Dhaka')->format('Y-m');
        if ($limit === null || ($limit['told'] ?? null) === $month || ($cost = $this->monthCost()) < $limit['limit']) {
            return;
        }
        SystemSetting::put('message_cost', ['limit' => $limit['limit'], 'told' => $month]);
        $show = new Show;
        foreach (Admin::query()->where('active', true)->pluck('email') as $to) {
            try {
                Mail::to($to)->send(new PlainMail('মেসেজের খরচ সীমা ছাড়িয়েছে', 'এই মাসে মেসেজের আনুমানিক খরচ '.$show->taka($cost).'। আপনার দেওয়া সীমা '.$show->taka($limit['limit']).'। বিস্তারিত অ্যাডমিনের "মেসেজের হিসাব" পেজে।'));
            } catch (Throwable $e) {
                Log::warning('The cost alert was not mailed: '.$e::class);
            }
        }
    }

    // ------------------------------------------------------------------ helpers

    private function book(Customer $c): string
    {
        $c->link_token ?? $c->update(['link_token' => Str::random(32)]);

        return url("k/$c->link_token");
    }

    private function show(): Show
    {
        return new Show;
    }

    private function quietly(callable $do): void
    {
        try {
            $do();
        } catch (Throwable $e) {
            Log::error('An automatic message was not made: '.$e->getMessage());
        }
    }
}
