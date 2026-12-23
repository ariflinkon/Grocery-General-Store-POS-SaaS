<?php

namespace App\Http;

use App\Models\Batch;
use App\Models\Branch;
use App\Models\Customer;
use App\Models\Delivery;
use App\Models\Notice;
use App\Models\Offer;
use App\Models\Product;
use App\Models\ProductUnit;
use App\Models\Sale;
use App\Models\SaleItem;
use App\Models\Shop;
use App\Models\User;
use App\Services\Ai;
use App\Services\AutoMessages;
use App\Services\Channels;
use App\Support\Tenant;
use Illuminate\Support\Collection;

/**
 * What leaves the server, field by field. A model is never sent as it is, so a new column cannot leak.
 * Cost and profit are only in the functions that say so, and those stand behind the `cost` ability.
 */
class Present
{
    public static function me(User $user, Shop $shop): array
    {
        return [
            'user' => self::person($user) + ['abilities' => $user->abilities()],
            'shop' => self::shop($shop),
            'share' => app(Channels::class)->shareOn(),
            ...self::extras($user, $shop),
            'branch' => ['id' => Tenant::branchId(), 'name' => Branch::query()->find(Tenant::branchId())->name, 'all' => Branch::query()->orderBy('id')->get(['id', 'name'])->map(fn (Branch $b) => ['id' => $b->id, 'name' => $b->name])],
            'notices' => $user->allows('settings') ? Notice::query()->where('id', '>', $user->notices_seen)->count() : 0,
        ];
    }

    /** Only what is open to this shop. What is off leaves no trace in the answer. */
    private static function extras(User $user, Shop $shop): array
    {
        $open = $user->allows('approve') ? app(AutoMessages::class)->open($shop) : [];

        return ($open === [] ? [] : ['messages' => $open]) + ($user->allows('reports') && app(Ai::class)->on() ? ['ai' => true] : []);
    }

    public static function person(User $u): array
    {
        return ['id' => $u->id, 'name' => $u->name, 'email' => $u->email, 'phone' => $u->phone, 'role' => $u->role, 'discount_limit_bp' => $u->discount_limit_bp, 'active' => $u->active];
    }

    public static function shop(Shop $s): array
    {
        $plan = $s->plan;

        return [
            'id' => $s->id, 'name' => $s->name, 'phone' => $s->phone, 'address' => $s->address,
            'logo' => $s->logo ? asset("uploads/$s->logo") : null, 'bangla_qr' => $s->bangla_qr ? asset("uploads/$s->bangla_qr") : null,
            'settings' => array_merge(Shop::SETTINGS, $s->settings), 'status' => $s->writable() ? $s->status : ($s->status === 'suspended' ? 'suspended' : 'expired'),
            'access_until' => $s->access_until?->toIso8601String(), 'writable' => $s->writable(), 'locked_until' => $s->locked_until?->format('Y-m-d'),
            'plan' => $plan === null ? null : ['code' => $plan->code, 'name_bn' => $plan->name_bn, 'name_en' => $plan->name_en, 'limits' => $plan->limits, 'features' => $plan->features],
        ];
    }

    public static function offer(Offer $o): array
    {
        return ['id' => $o->id, 'name' => $o->name, 'kind' => $o->kind, 'rule' => $o->rule, 'members_only' => $o->members_only, 'starts_on' => $o->starts_on, 'ends_on' => $o->ends_on, 'ended' => $o->ended_at !== null];
    }

    /** @param  Collection<int, int>|null  $here  stock of one branch, when the shop has several */
    public static function product(Product $p, ?Collection $here = null): array
    {
        return [
            'id' => $p->id, 'name_bn' => $p->name_bn, 'name_en' => $p->name_en, 'shortcode' => $p->shortcode, 'plu' => $p->plu, 'base' => $p->base, 'category' => $p->category?->name_bn,
            'low_stock' => $p->low_stock, 'track_expiry' => $p->track_expiry, 'on_price_list' => $p->on_price_list, 'active' => $p->active, 'vat_bp' => $p->vat_bp, 'stock' => $here === null ? $p->stock_qty : ($here[$p->id] ?? 0),
            'units' => $p->units->where('active', true)->values()->map(fn (ProductUnit $u) => [
                'id' => $u->id, 'name_bn' => $u->name_bn, 'name_en' => $u->name_en, 'factor' => $u->factor, 'retail' => $u->retail, 'wholesale' => $u->wholesale, 'mrp' => $u->mrp, 'gov_price' => $u->gov_price,
                'is_default' => $u->is_default, 'barcodes' => $p->barcodes->where('product_unit_id', $u->id)->pluck('code')->values(),
            ]),
        ];
    }

    /** With cost: only for people with the `cost` ability. */
    public static function batchWithCost(Batch $b): array
    {
        return ['id' => $b->id, 'batch_no' => $b->batch_no, 'expiry' => $b->expiry?->format('Y-m-d'), 'mrp' => $b->mrp, 'qty' => $b->qty_on_hand, 'cost' => $b->cost_on_hand, 'shortfall' => $b->is_shortfall,
            'qty_in' => $b->qty_in, 'cost_in' => $b->cost_in, 'received_at' => $b->created_at?->toIso8601String()];
    }

    public static function customer(Customer $c, int $due, int $points = 0): array
    {
        return ['id' => $c->id, 'uuid' => $c->uuid, 'name' => $c->name, 'phone' => $c->phone, 'address' => $c->address, 'tier' => $c->tier, 'credit_limit' => $c->credit_limit, 'due_date' => $c->due_date?->format('Y-m-d'), 'reminded_at' => $c->reminded_at?->toIso8601String(), 'due' => $due,
            'member_no' => $c->member_no, 'member_until' => $c->member_until?->format('Y-m-d'), 'points' => $points];
    }

    public static function sale(Sale $s, bool $full = false): array
    {
        $row = [
            'id' => $s->id, 'uuid' => $s->uuid, 'memo_no' => $s->memo_no, 'sold_at' => $s->sold_at->toIso8601String(), 'seller' => $s->user?->name, 'customer' => $s->customer ? ['name' => $s->customer->name, 'phone' => $s->customer->phone, 'uuid' => $s->customer->uuid] : null,
            'total' => $s->total, 'status' => $s->status, 'flags' => $s->flags ?? [], 'payments' => $s->payments->map(fn ($p) => ['method' => $p->method, 'amount' => $p->amount, 'tendered' => $p->tendered]),
            'returned' => (int) $s->returns->sum('amount'),
        ];
        if (! $full) {
            return $row;
        }
        $back = $s->returns->flatMap->items->groupBy('sale_item_id')->map->sum('qty');

        $d = Delivery::query()->where('sale_id', $s->id)->first();

        return $row + [
            'delivery' => $d ? ['name' => $d->name, 'phone' => $d->phone, 'address' => $d->address, 'charge' => $d->charge, 'note' => $d->note] : null,
            'tier' => $s->tier, 'subtotal' => $s->subtotal, 'discount' => $s->discount, 'rounding' => $s->rounding, 'vat' => $s->vat, 'buyer_bin' => $s->buyer_bin, 'void_reason' => $s->void_reason, 'token' => $s->link_revoked ? null : $s->public_token,
            'items' => $s->items->map(fn (SaleItem $i) => ['id' => $i->id, 'product_id' => $i->product_id, 'name_bn' => $i->name_bn, 'name_en' => $i->name_en, 'unit_bn' => $i->unit_bn, 'unit_en' => $i->unit_en, 'base' => $i->base, 'factor' => $i->factor,
                'qty' => $i->qty, 'unit_price' => $i->unit_price, 'discount' => $i->discount, 'total' => $i->total, 'net' => $i->net, 'offer' => $i->offer_off, 'vat_bp' => $i->vat_bp, 'vat' => $i->vat, 'returned_qty' => (int) ($back[$i->id] ?? 0)]),
        ];
    }
}
