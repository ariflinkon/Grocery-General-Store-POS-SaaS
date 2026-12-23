<?php

namespace App\Http\Controllers\Shop;

use App\Domain\DomainError;
use App\Domain\Dues;
use App\Http\Controllers\Controller;
use App\Http\Present;
use App\Models\Cheque;
use App\Models\Customer;
use App\Models\DepositEntry;
use App\Models\DepositItem;
use App\Models\DueEntry;
use App\Models\Halkhata;
use App\Models\HalkhataGuest;
use App\Models\Product;
use App\Models\ProductUnit;
use App\Models\Sale;
use App\Models\StandingList;
use App\Models\Supplier;
use App\Services\AutoMessages;
use App\Support\Audit;
use App\Support\Tenant;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/** The due book and everything around it: reminders, monthly bills, halkhata, standing lists, cheques and empties. */
class DueController extends Controller
{
    private const CUSTOMER = ['uuid' => 'required|uuid', 'name' => 'required|string|max:120', 'phone' => 'nullable|string|max:20', 'address' => 'nullable|string|max:190', 'opening_due' => 'nullable|integer|min:0|max:100000000000'];

    public function __construct(private Dues $dues) {}

    public function customer(int $id)
    {
        $c = Customer::query()->findOrFail($id);
        $entries = DueEntry::query()->where('customer_id', $c->id)->orderBy('occurred_at')->orderBy('id')->get();
        $memos = Sale::query()->whereIn('id', $entries->where('ref_type', 'sale')->pluck('ref_id'))->pluck('memo_no', 'id');
        $balance = 0;

        return $this->show($c) + ['link' => $this->address($c), 'lists' => $this->listsOf($c), 'entries' => $entries->map(function (DueEntry $e) use (&$balance, $memos) {
            $balance += $e->amount;

            return ['id' => $e->id, 'type' => $e->type, 'amount' => $e->amount, 'balance' => $balance, 'sale_id' => $e->ref_type === 'sale' ? $e->ref_id : null, 'memo_no' => $e->ref_type === 'sale' ? $memos[$e->ref_id] ?? null : null, 'note' => $e->note, 'at' => $e->occurred_at->toIso8601String()];
        })];
    }

    public function save(Request $request)
    {
        $data = $request->validate(self::CUSTOMER + ['tier' => 'in:retail,wholesale', 'due_date' => 'nullable|date_format:Y-m-d', 'credit_limit' => 'nullable|integer|min:0|max:100000000000', 'email' => 'nullable|email|max:190', 'no_messages' => 'boolean']);
        // Only the owner and managers decide how much credit somebody gets, and at which price they buy.
        if (! Tenant::user()->allows('approve')) {
            unset($data['credit_limit'], $data['tier'], $data['email'], $data['no_messages']);
        }

        return $this->show($this->store($data));
    }

    /** The whole old paper book at once. Sending the same rows again adds nothing. */
    public function import(Request $request)
    {
        $rows = $request->validate(['rows' => 'required|array|list|min:1|max:1000'] + collect(self::CUSTOMER)->mapWithKeys(fn ($r, $k) => ["rows.*.$k" => $r])->all())['rows'];
        $added = DB::transaction(fn () => collect($rows)->filter(fn (array $r) => $this->store($r)->wasRecentlyCreated)->count());
        Audit::log('customers.import', (string) $added);

        return ['added' => $added];
    }

    private function store(array $data): Customer
    {
        return DB::transaction(function () use ($data) {
            $customer = Customer::query()->updateOrCreate(['uuid' => $data['uuid']], collect($data)->except(['uuid', 'opening_due'])->all());
            if ($customer->wasRecentlyCreated && ($data['opening_due'] ?? 0) > 0) {
                DueEntry::create(['customer_id' => $customer->id, 'type' => 'opening', 'amount' => $data['opening_due'], 'user_id' => Tenant::user()->id, 'occurred_at' => now()]);
            }

            return $customer;
        });
    }

    public function receive(Request $request, int $id)
    {
        $data = $request->validate(['uuid' => 'required|uuid', 'amount' => 'required|integer|min:1', 'method' => 'required|in:cash,bkash,nagad,rocket,card,bank', 'note' => 'nullable|string|max:190', 'due_date' => 'nullable|date_format:Y-m-d', 'halkhata_id' => 'nullable|integer']);
        isset($data['halkhata_id']) && Halkhata::query()->findOrFail($data['halkhata_id']);

        return $this->show($this->dues->receive($id, $data));
    }

    public function ages()
    {
        return ['limits' => Dues::AGES, 'customers' => $this->dues->ages()->map(fn (array $a, int $id) => ['id' => $id] + $a)->values()];
    }

    public function statement(Request $request, int $id)
    {
        $customer = Customer::query()->findOrFail($id);

        return ['statement' => $this->dues->statement($customer, $request->validate(['month' => 'required|date_format:Y-m'])['month'])];
    }

    /** A page the customer can open. Taking it back ends the old address for good; the next one is new. */
    public function link(Request $request, int $id)
    {
        $on = $request->validate(['on' => 'required|boolean'])['on'];
        $customer = Customer::query()->findOrFail($id);
        $customer->update(['link_token' => $on ? ($customer->link_token ?? Str::random(32)) : null]);

        return ['link' => $this->address($customer)];
    }

    // ------------------------------------------------------------------ standing lists

    public function saveList(Request $request, int $id)
    {
        $customer = Customer::query()->findOrFail($id);
        $data = $request->validate(['id' => 'nullable|integer', 'name' => 'required|string|max:80', 'items' => 'required|array|list|min:1|max:100', 'items.*.product_id' => 'required|integer', 'items.*.unit_id' => 'required|integer', 'items.*.qty' => 'required|integer|min:1|max:100000000']);
        $this->own($data['items']);
        $list = isset($data['id']) ? StandingList::query()->where('customer_id', $customer->id)->findOrFail($data['id']) : new StandingList(['customer_id' => $customer->id]);
        $list->fill(['name' => $data['name'], 'items' => $this->numbers($data['items'])])->save();

        return ['lists' => $this->listsOf($customer)];
    }

    public function dropList(int $id, int $list)
    {
        $customer = Customer::query()->findOrFail($id);
        StandingList::query()->where('customer_id', $customer->id)->findOrFail($list)->delete();

        return ['lists' => $this->listsOf($customer)];
    }

    // ------------------------------------------------------------------ halkhata

    public function halkhatas()
    {
        return ['halkhatas' => Halkhata::query()->latest('held_on')->limit(20)->get()->map(fn (Halkhata $h) => $this->event($h))];
    }

    public function halkhata(int $id)
    {
        $h = Halkhata::query()->with('guests.customer')->findOrFail($id);
        $due = DueEntry::query()->whereIn('customer_id', $h->guests->pluck('customer_id'))->groupBy('customer_id')->selectRaw('customer_id, sum(amount) as due')->pluck('due', 'customer_id');
        $paid = $this->collected($h)->groupBy('customer_id')->selectRaw('customer_id, sum(-amount) as paid')->pluck('paid', 'customer_id');

        return ['halkhata' => $this->event($h) + ['guests' => $h->guests->map(fn (HalkhataGuest $g) => ['customer_id' => $g->customer_id, 'uuid' => $g->customer->uuid, 'name' => $g->customer->name, 'phone' => $g->customer->phone, 'due_then' => $g->due_then, 'due' => (int) ($due[$g->customer_id] ?? 0), 'paid' => (int) ($paid[$g->customer_id] ?? 0), 'invited' => $g->invited_at !== null])->sortByDesc('due')->values()]];
    }

    /** Everybody who owes something is a guest. */
    public function openHalkhata(Request $request)
    {
        $data = $request->validate(['uuid' => 'required|uuid', 'title' => 'required|string|max:120', 'held_on' => 'required|date_format:Y-m-d']);
        $h = DB::transaction(function () use ($data) {
            $h = Halkhata::query()->firstOrCreate(['uuid' => $data['uuid']], ['title' => $data['title'], 'held_on' => $data['held_on'], 'user_id' => Tenant::user()->id]);
            if ($h->wasRecentlyCreated) {
                DueEntry::query()->groupBy('customer_id')->selectRaw('customer_id, sum(amount) as due')->havingRaw('sum(amount) > 0')->get()->each(fn ($r) => HalkhataGuest::create(['halkhata_id' => $h->id, 'customer_id' => $r->customer_id, 'due_then' => (int) $r->due]));
            }

            return $h;
        });

        return $this->halkhata($h->id);
    }

    public function invited(int $id, int $customer)
    {
        HalkhataGuest::query()->where(['halkhata_id' => Halkhata::query()->findOrFail($id)->id, 'customer_id' => $customer])->firstOrFail()->update(['invited_at' => now()]);

        return ['ok' => true];
    }

    private function collected(Halkhata $h)
    {
        return DueEntry::query()->where(['ref_type' => 'halkhata', 'ref_id' => $h->id, 'type' => 'receive']);
    }

    private function event(Halkhata $h): array
    {
        return ['id' => $h->id, 'title' => $h->title, 'held_on' => $h->held_on->format('Y-m-d'), 'people' => $h->guests()->count(), 'due_then' => (int) $h->guests()->sum('due_then'), 'collected' => -(int) $this->collected($h)->sum('amount')];
    }

    // ------------------------------------------------------------------ cheques

    public function cheques()
    {
        return ['cheques' => Cheque::query()->with(['customer', 'supplier'])->orderByRaw("case when status = 'waiting' then 0 else 1 end")->orderBy('due_on')->limit(200)->get()->map(fn (Cheque $c) => ['id' => $c->id, 'in' => $c->customer_id !== null, 'party' => $c->customer?->name ?? $c->supplier?->name, 'bank' => $c->bank, 'number' => $c->number, 'amount' => $c->amount, 'due_on' => $c->due_on->format('Y-m-d'), 'status' => $c->status, 'note' => $c->note])];
    }

    public function saveCheque(Request $request)
    {
        $data = $request->validate(['uuid' => 'required|uuid', 'customer_id' => 'nullable|integer|required_without:supplier_id|prohibits:supplier_id', 'supplier_id' => 'nullable|integer', 'bank' => 'required|string|max:80', 'number' => 'required|string|max:40', 'amount' => 'required|integer|min:1', 'due_on' => 'required|date_format:Y-m-d', 'note' => 'nullable|string|max:190']);
        isset($data['customer_id']) ? Customer::query()->findOrFail($data['customer_id']) : Supplier::query()->findOrFail($data['supplier_id']);
        Cheque::query()->firstOrCreate(['uuid' => $data['uuid']], $data + ['user_id' => Tenant::user()->id]);

        return $this->cheques();
    }

    public function settleCheque(Request $request, int $id)
    {
        $this->dues->settleCheque(Cheque::query()->findOrFail($id), $request->validate(['status' => 'required|in:cleared,bounced,cancelled'])['status']);

        return $this->cheques();
    }

    // ------------------------------------------------------------------ empties

    public function deposits()
    {
        $rows = DepositEntry::query()->groupBy('deposit_item_id', 'customer_id', 'supplier_id')->selectRaw('deposit_item_id, customer_id, supplier_id, sum(qty) as qty, sum(amount) as amount')->havingRaw('sum(qty) <> 0 or sum(amount) <> 0')->get();
        $names = [Customer::query()->whereIn('id', $rows->pluck('customer_id'))->pluck('name', 'id'), Supplier::query()->whereIn('id', $rows->pluck('supplier_id'))->pluck('name', 'id')];

        return ['items' => DepositItem::query()->orderBy('id')->get()->map(fn (DepositItem $i) => $i->only(['id', 'name', 'value', 'active'])),
            'held' => $rows->map(fn ($r) => ['item_id' => $r->deposit_item_id, 'customer_id' => $r->customer_id, 'supplier_id' => $r->supplier_id, 'name' => $names[$r->customer_id ? 0 : 1][$r->customer_id ?? $r->supplier_id] ?? '', 'qty' => (int) $r->qty, 'amount' => (int) $r->amount])];
    }

    public function depositItem(Request $request)
    {
        $data = $request->validate(['id' => 'nullable|integer', 'name' => 'required|string|max:80', 'value' => 'required|integer|min:0', 'active' => 'boolean']);
        isset($data['id']) ? DepositItem::query()->findOrFail($data['id'])->update($data) : DepositItem::create($data);

        return $this->deposits();
    }

    public function deposit(Request $request)
    {
        $data = $request->validate(['uuid' => 'required|uuid', 'item_id' => 'required|integer', 'customer_id' => 'nullable|integer|required_without:supplier_id|prohibits:supplier_id', 'supplier_id' => 'nullable|integer', 'qty' => 'required|integer|between:-10000,10000|not_in:0', 'amount' => 'required|integer|between:-1000000000,1000000000', 'note' => 'nullable|string|max:190']);
        if (isset($data['supplier_id']) && ! Tenant::user()->allows('purchase')) {
            throw new DomainError('not_allowed', 'এই কাজের অনুমতি আপনার নেই।', 'You are not allowed to do this.', 403);
        }
        DepositItem::query()->findOrFail($data['item_id']);
        $this->dues->deposit(array_map(fn ($v) => is_numeric($v) ? (int) $v : $v, $data));

        return $this->deposits();
    }

    // ------------------------------------------------------------------ helpers

    private function show(Customer $c): array
    {
        $open = Tenant::user()->allows('approve') && app(AutoMessages::class)->open(Tenant::shop()) !== [];

        return ['customer' => Present::customer($c->refresh(), $this->dues->owed($c->id)) + ($open ? ['email' => $c->email, 'no_messages' => $c->no_messages] : [])];
    }

    private function address(Customer $c): ?string
    {
        return $c->link_token === null ? null : url("k/$c->link_token");
    }

    private function listsOf(Customer $c)
    {
        return StandingList::query()->where('customer_id', $c->id)->orderBy('id')->get()->map(fn (StandingList $l) => $l->only(['id', 'name', 'items']));
    }

    /** Products and units of this shop only. */
    private function own(array $items): void
    {
        foreach ($items as $i) {
            Product::query()->findOrFail($i['product_id']);
            ProductUnit::query()->where('product_id', $i['product_id'])->findOrFail($i['unit_id']);
        }
    }

    private function numbers(array $items): array
    {
        return array_map(fn (array $i) => ['product_id' => (int) $i['product_id'], 'unit_id' => (int) $i['unit_id'], 'qty' => (int) $i['qty']], $items);
    }
}
