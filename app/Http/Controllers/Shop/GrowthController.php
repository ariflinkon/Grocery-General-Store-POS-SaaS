<?php

namespace App\Http\Controllers\Shop;

use App\Domain\Deliveries;
use App\Domain\DomainError;
use App\Domain\Offers;
use App\Domain\Points;
use App\Domain\Sales;
use App\Http\Controllers\Controller;
use App\Http\Present;
use App\Models\Customer;
use App\Models\Delivery;
use App\Models\Offer;
use App\Models\PointEntry;
use App\Models\Product;
use App\Models\SaleItem;
use App\Support\Audit;
use App\Support\Tenant;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/** Offers, points and members, and home delivery. */
class GrowthController extends Controller
{
    // ------------------------------------------------------------------ offers

    public function offers()
    {
        $used = SaleItem::query()->join('sales', 'sales.id', '=', 'sale_items.sale_id')->where('sales.status', 'active')->whereNotNull('offer_id')->groupBy('offer_id')->selectRaw('offer_id, count(distinct sale_id) as bills, sum(offer_off) as off')->get()->keyBy('offer_id');

        return ['offers' => Offer::query()->latest('id')->limit(200)->get()->map(fn (Offer $o) => Present::offer($o) + ['bills' => (int) ($used[$o->id]->bills ?? 0), 'off' => (int) ($used[$o->id]->off ?? 0)])];
    }

    public function saveOffer(Request $request)
    {
        $data = $request->validate(['name' => 'required|string|max:120', 'kind' => 'required|in:'.implode(',', Offers::KINDS), 'members_only' => 'boolean', 'starts_on' => 'required|date_format:Y-m-d', 'ends_on' => 'nullable|date_format:Y-m-d|after_or_equal:starts_on', 'rule' => 'required|array']);
        $id = 'required|integer|min:1';
        $rule = validator($data['rule'], match ($data['kind']) {
            'percent' => ['bp' => 'required|integer|between:1,10000', 'product_ids' => 'array|max:200', 'product_ids.*' => $id, 'category' => 'nullable|string|max:80', 'min_qty' => 'nullable|integer|min:1'],
            'less' => ['off' => 'required|integer|min:1', 'per' => $id, 'product_ids' => 'required|array|min:1|max:200', 'product_ids.*' => $id, 'min_qty' => 'nullable|integer|min:1'],
            'bundle' => ['items' => 'required|array|list|between:2,8', 'items.*.product_id' => $id.'|distinct', 'items.*.qty' => $id, 'price' => $id, 'max' => 'nullable|integer|min:1'],
            'free' => ['product_id' => $id, 'qty' => $id, 'free_product_id' => $id, 'free_qty' => $id, 'max' => 'nullable|integer|min:1'],
        })->validate();
        $rule = $this->numbers($rule);
        $products = collect([$rule['product_ids'] ?? [], array_column($rule['items'] ?? [], 'product_id'), [$rule['product_id'] ?? null, $rule['free_product_id'] ?? null]])->flatten()->filter()->unique();
        if (Product::query()->whereIn('id', $products)->count() !== $products->count()) {
            throw new DomainError('product_not_found', 'পণ্যটি এই দোকানে নেই।', 'This product is not in this shop.', 404);
        }
        $offer = Offer::create(['rule' => array_filter($rule, fn ($v) => $v !== null && $v !== []), 'user_id' => Tenant::user()->id] + $data);
        Audit::log('offer.start', $offer->name);

        return $this->offers();
    }

    public function endOffer(int $id)
    {
        $offer = Offer::query()->findOrFail($id);
        $offer->ended_at ?? $offer->update(['ended_at' => now()]);
        Audit::log('offer.end', $offer->name);

        return $this->offers();
    }

    private function numbers(array $a): array
    {
        return array_map(fn ($v) => is_array($v) ? $this->numbers($v) : (is_numeric($v) ? (int) $v : $v), $a);
    }

    // ------------------------------------------------------------------ members and points

    /** A card number and how long it holds. An empty number ends the membership. */
    public function member(Request $request, int $id)
    {
        $customer = Customer::query()->findOrFail($id);
        $data = $request->validate(['member' => 'required|boolean', 'member_no' => 'nullable|string|regex:/^\d{4,20}$/', 'member_until' => 'nullable|date_format:Y-m-d']);
        $no = null;
        if ($data['member']) {
            $no = $data['member_no'] ?? $customer->member_no ?? (string) (max(100000, (int) Customer::query()->whereNotNull('member_no')->whereRaw('length(member_no) = 6')->max('member_no')) + 1);
            if (Customer::query()->where('member_no', $no)->whereKeyNot($id)->exists()) {
                throw new DomainError('member_no_taken', 'এই কার্ড নম্বর আরেকজনের।', 'Somebody else has this card number.');
            }
        }
        $customer->update(['member_no' => $no, 'member_until' => $no === null ? null : $data['member_until'] ?? null]);

        return $this->points($id);
    }

    public function points(int $id)
    {
        $c = Customer::query()->findOrFail($id);
        $entries = PointEntry::query()->where('customer_id', $id)->latest('id')->limit(100)->get();

        return ['member_no' => $c->member_no, 'member_until' => $c->member_until?->format('Y-m-d'), 'points' => app(Points::class)->balance($id),
            'entries' => $entries->map(fn (PointEntry $e) => ['id' => $e->id, 'type' => $e->type, 'points' => $e->points, 'note' => $e->note, 'at' => $e->created_at->toIso8601String()])];
    }

    public function adjustPoints(Request $request, int $id, Points $points)
    {
        $data = $request->validate(['points' => 'required|integer|between:-1000000,1000000|not_in:0', 'note' => 'required|string|max:190']);
        DB::transaction(function () use ($id, $data, $points) {
            $c = Customer::query()->whereKey($id)->lockForUpdate()->firstOrFail();
            if ($points->balance($id) + $data['points'] < 0) {
                throw new DomainError('points_short', "{$c->name}-এর এত পয়েন্ট নেই।", "{$c->name} does not have that many points.");
            }
            $points->write($id, 'adjust', (int) $data['points'], note: $data['note']);
            $c->touch();
            Audit::log('points.adjust', $c->name, ['points' => (int) $data['points'], 'note' => $data['note']]);
        });

        return $this->points($id);
    }

    // ------------------------------------------------------------------ delivery

    public function deliveries()
    {
        $q = Delivery::query()->with(['sale.items', 'sale.payments', 'sale.customer', 'sale.user', 'sale.returns']);
        $open = (clone $q)->whereIn('status', ['waiting', 'out'])->orderBy('id')->get();
        $done = (clone $q)->whereIn('status', ['done', 'back'])->latest('done_at')->limit(50)->get();

        return ['deliveries' => $open->concat($done)->map(fn (Delivery $d) => ['id' => $d->id, 'status' => $d->status, 'name' => $d->name, 'phone' => $d->phone, 'address' => $d->address, 'charge' => $d->charge, 'cod' => $d->cod, 'rider' => $d->rider, 'note' => $d->note, 'paid_to' => $d->paid_to,
            'at' => $d->created_at->toIso8601String(), 'done_at' => $d->done_at?->toIso8601String(), 'sale_id' => $d->sale_id, 'memo_no' => $d->sale->memo_no, 'total' => $d->sale->total, 'items' => $d->sale->items->count()]),
            'riders' => Delivery::query()->whereNotNull('rider')->distinct()->limit(30)->pluck('rider')];
    }

    public function moveDelivery(Request $request, int $id, Deliveries $deliveries, Sales $sales)
    {
        $data = $request->validate(['to' => 'required|in:out,done,back', 'rider' => 'nullable|string|max:120', 'account' => 'nullable|required_if:to,done|in:cash,bkash,nagad,rocket,card,bank', 'reason' => 'nullable|required_if:to,back|string|max:190']);
        if ($data['to'] === 'back' && ! Tenant::user()->allows('void')) {
            throw new DomainError('not_allowed', 'এই কাজের অনুমতি আপনার নেই।', 'You are not allowed to do this.', 403);
        }
        match ($data['to']) {
            'out' => $deliveries->send($id, $data['rider'] ?? null),
            'done' => $deliveries->done($id, $data['account']),
            'back' => $deliveries->back($id, $data['reason'], $sales),
        };

        return $this->deliveries();
    }
}
