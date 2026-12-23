<?php

namespace App\Http\Controllers\Shop;

use App\Domain\DomainError;
use App\Domain\Sales;
use App\Http\Controllers\Controller;
use App\Http\Present;
use App\Models\Customer;
use App\Models\Sale;
use App\Models\ShareEvent;
use App\Models\User;
use App\Services\AutoMessages;
use App\Support\Tenant;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Validator;
use Throwable;

class SaleController extends Controller
{
    private const MONEY = 'integer|min:0|max:100000000000';

    private const RULES = [
        'uuid' => 'required|uuid', 'memo_no' => 'required|string|max:24', 'sold_at' => 'required|date', 'seller_id' => 'required|integer', 'tier' => 'required|in:retail,wholesale',
        'public_token' => 'required|string|regex:/^[A-Za-z0-9_-]{22,64}$/', 'approve' => 'boolean',
        'discount' => 'required|'.self::MONEY, 'rounding' => 'required|integer|between:-500,500', 'total' => 'required|'.self::MONEY,
        'customer' => 'nullable|array', 'customer.uuid' => 'required_with:customer|uuid', 'customer.name' => 'nullable|string|max:120', 'customer.phone' => 'nullable|string|max:20',
        'items' => 'required|array|list|min:1|max:300', 'items.*.product_id' => 'required|integer', 'items.*.unit_id' => 'required|integer', 'items.*.qty' => 'required|integer|min:1|max:100000000',
        'items.*.unit_price' => 'required|'.self::MONEY, 'items.*.discount' => 'nullable|'.self::MONEY, 'items.*.amount' => 'nullable|integer|min:1|max:100000000000',
        'items.*.offer' => 'nullable|'.self::MONEY, 'items.*.vat_bp' => 'nullable|integer|between:0,10000', 'buyer_bin' => 'nullable|string|max:30',
        'delivery' => 'nullable|array', 'delivery.name' => 'required_with:delivery|string|max:120', 'delivery.phone' => 'nullable|string|max:20', 'delivery.address' => 'required_with:delivery|string|max:255', 'delivery.charge' => 'nullable|'.self::MONEY, 'delivery.note' => 'nullable|string|max:190',
        'payments' => 'present|array|list|max:8', 'payments.*.method' => 'required|in:cash,bkash,nagad,rocket,card,due,exchange,points,cod', 'payments.*.amount' => 'required|'.self::MONEY,
        'payments.*.tendered' => 'nullable|'.self::MONEY, 'payments.*.ref' => 'nullable|string|max:60',
    ];

    /** Bills of a device, one by one: a bad one does not hold up the others. */
    public function sync(Request $request, Sales $sales, AutoMessages $messages)
    {
        $request->validate(['sales' => 'required|array|list|max:50']);
        $people = User::query()->where('shop_id', Tenant::id())->get()->keyBy('id');

        return ['results' => array_map(function ($raw) use ($sales, $messages, $people) {
            $uuid = is_array($raw) && is_string($raw['uuid'] ?? null) ? $raw['uuid'] : null;
            try {
                $check = Validator::make((array) $raw, self::RULES);
                if ($check->fails()) {
                    throw new DomainError('invalid', 'বিলের তথ্য ঠিক নেই।', $check->errors()->first());
                }
                $data = $this->typed($check->validated());
                $seller = $people[$data['seller_id']] ?? throw new DomainError('seller_unknown', 'বিক্রেতা এই দোকানের নয়।', 'The seller is not of this shop.', 403);
                $done = $sales->record($data, Tenant::device(), $seller);
                $done['duplicate'] || $messages->afterSale($done['sale']);

                return ['uuid' => $uuid, 'status' => $done['duplicate'] ? 'duplicate' : 'stored', 'id' => $done['sale']->id, 'flags' => $done['sale']->flags ?? []];
            } catch (DomainError $e) {
                return ['uuid' => $uuid, 'status' => 'rejected'] + $e->body();
            } catch (Throwable $e) {
                Log::error('A bill was not stored: '.$e->getMessage(), ['uuid' => $uuid]);

                return ['uuid' => $uuid, 'status' => 'retry'];   // the device keeps it and tries again
            }
        }, $request->input('sales'))];
    }

    public function index(Request $request)
    {
        $data = $request->validate(['q' => 'nullable|string|max:60', 'date' => 'nullable|date_format:Y-m-d', 'page' => 'nullable|integer|min:1']);
        $q = Sale::query()->with(['payments', 'customer', 'user', 'returns']);
        if (filled($data['q'] ?? null)) {
            $like = '%'.addcslashes($data['q'], '%_\\').'%';
            $q->where(fn ($w) => $w->where('memo_no', 'like', $like)->orWhereHas('customer', fn ($c) => $c->where('name', 'like', $like)->orWhere('phone', 'like', $like)));
        } else {
            $day = Carbon::parse($data['date'] ?? now('Asia/Dhaka')->toDateString(), 'Asia/Dhaka');
            $q->whereBetween('sold_at', [$day->copy()->utc(), $day->copy()->endOfDay()->utc()]);
        }
        // A cashier sees their own bills.
        Tenant::user()->allows('approve') || $q->where('user_id', Tenant::user()->id);
        $page = $q->orderByDesc('sold_at')->orderByDesc('id')->simplePaginate(50);

        return ['sales' => $page->getCollection()->map(fn (Sale $s) => Present::sale($s)), 'more' => $page->hasMorePages()];
    }

    public function show(int $id)
    {
        return ['sale' => Present::sale($this->find($id), true)];
    }

    public function void(Request $request, int $id, Sales $sales)
    {
        $data = $request->validate(['reason' => 'required|string|max:190']);

        return ['sale' => Present::sale($this->find($sales->void($this->find($id), $data['reason'])->id), true)];
    }

    public function takeBack(Request $request, int $id, Sales $sales)
    {
        $data = $request->validate(['uuid' => 'required|uuid', 'method' => 'required|in:cash,bkash,nagad,rocket,due,exchange', 'reason' => 'nullable|string|max:190',
            'items' => 'required|array|list|min:1', 'items.*.sale_item_id' => 'required|integer|distinct', 'items.*.qty' => 'required|integer|min:1', 'items.*.damaged' => 'boolean']);
        $return = $sales->takeBack($this->find($id), $data);

        return ['return' => ['uuid' => $return->uuid, 'amount' => $return->amount, 'method' => $return->method], 'sale' => Present::sale($this->find($id), true)];
    }

    public function link(Request $request, int $id)
    {
        $data = $request->validate(['revoked' => 'required|boolean']);
        $this->find($id)->update(['link_revoked' => $data['revoked']]);

        return ['sale' => Present::sale($this->find($id), true)];
    }

    /** Counts presses of the share button, nothing else. */
    public function shared(Request $request)
    {
        $data = $request->validate(['kind' => 'required|in:receipt,due,statement,order,link,halkhata', 'customer' => 'nullable|uuid']);
        ShareEvent::create(['kind' => $data['kind'], 'user_id' => Tenant::user()->id]);
        if ($data['kind'] === 'due' && isset($data['customer'])) {
            Customer::query()->where('uuid', $data['customer'])->first()?->update(['reminded_at' => now()]);
        }

        return ['ok' => true];
    }

    private function find(int $id): Sale
    {
        $q = Sale::query()->with(['items', 'payments', 'customer', 'user', 'returns.items']);
        Tenant::user()->allows('approve') || $q->where('user_id', Tenant::user()->id);

        return $q->findOrFail($id);
    }

    /** Whole numbers as PHP integers, however JSON wrote them. */
    private function typed(array $d): array
    {
        $int = fn (array $row, array $keys) => array_merge($row, array_map(fn ($v) => $v === null ? null : (int) $v, array_intersect_key($row, array_flip($keys))));
        $d = $int($d, ['seller_id', 'discount', 'rounding', 'total']);
        $d['items'] = array_map(fn ($i) => $int($i, ['product_id', 'unit_id', 'qty', 'unit_price', 'discount', 'amount', 'offer', 'vat_bp']), $d['items']);
        isset($d['delivery']) && $d['delivery'] = $int($d['delivery'], ['charge']);
        $d['payments'] = array_map(fn ($p) => $int($p, ['amount', 'tendered']), $d['payments']);

        return $d;
    }
}
