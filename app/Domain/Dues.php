<?php

namespace App\Domain;

use App\Models\Cheque;
use App\Models\Customer;
use App\Models\DepositEntry;
use App\Models\DueEntry;
use App\Models\Sale;
use App\Models\Supplier;
use App\Models\SupplierEntry;
use App\Support\Audit;
use App\Support\Tenant;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/** The due book: money that comes in, how old a due is, the bill of a month, cheques and deposits on empties. */
class Dues
{
    /** Days since the goods were taken: up to 7, 8 to 15, 16 to 30, more. */
    public const AGES = [7, 15, 30];

    public function __construct(private CashBook $cash) {}

    public function owed(int $customerId): int
    {
        return (int) DueEntry::query()->where('customer_id', $customerId)->sum('amount');
    }

    /** @param array{uuid: string, amount: int, method: string, note?: ?string, due_date?: ?string, halkhata_id?: ?int} $data */
    public function receive(int $customerId, array $data): Customer
    {
        return DB::transaction(function () use ($customerId, $data) {
            $customer = Customer::query()->whereKey($customerId)->lockForUpdate()->firstOrFail();
            if (DueEntry::query()->where('uuid', $data['uuid'])->exists()) {
                return $customer;
            }
            if ($data['amount'] > $this->owed($customer->id)) {
                throw new DomainError('more_than_due', 'বাকির চেয়ে বেশি টাকা লেখা হয়েছে।', 'This is more than the customer owes.');
            }
            $event = isset($data['halkhata_id']) ? ['ref_type' => 'halkhata', 'ref_id' => $data['halkhata_id']] : [];
            $entry = DueEntry::create($event + ['uuid' => $data['uuid'], 'customer_id' => $customer->id, 'type' => 'receive', 'amount' => -$data['amount'], 'note' => $data['note'] ?? null, 'user_id' => Tenant::user()->id, 'occurred_at' => now()]);
            $this->cash->post($data['method'], 'due', $data['amount'], ['ref_type' => 'due_entry', 'ref_id' => $entry->id]);
            array_key_exists('due_date', $data) && $customer->update(['due_date' => $data['due_date']]);

            return $customer;
        });
    }

    /**
     * What is still owed, by age. A payment always clears the oldest goods first, as in the paper book.
     *
     * @return Collection<int, array{due: int, ages: list<int>, oldest: ?string}> by customer id, only those who owe
     */
    public function ages(): Collection
    {
        $now = now();

        return DueEntry::query()->orderBy('occurred_at')->orderBy('id')->get(['customer_id', 'amount', 'occurred_at'])->groupBy('customer_id')->map(function (Collection $rows) use ($now) {
            $paid = -(int) $rows->where('amount', '<', 0)->sum('amount');
            $ages = array_fill(0, count(self::AGES) + 1, 0);
            $oldest = null;
            foreach ($rows->where('amount', '>', 0) as $row) {
                $left = max(0, $row->amount - $paid);
                $paid = max(0, $paid - $row->amount);
                if ($left === 0) {
                    continue;
                }
                $oldest ??= $row->occurred_at->toIso8601String();
                $days = $row->occurred_at->diffInDays($now);
                $slot = 0;
                while ($slot < count(self::AGES) && $days > self::AGES[$slot]) {
                    $slot++;
                }
                $ages[$slot] += $left;
            }

            return ['due' => array_sum($ages), 'ages' => $ages, 'oldest' => $oldest];
        })->filter(fn (array $a) => $a['due'] > 0);
    }

    /** One customer's month with every item taken: what stood before, bills, money paid, what is left. */
    public function statement(Customer $customer, string $month): array
    {
        $from = Carbon::createFromFormat('!Y-m', $month, 'Asia/Dhaka');
        [$start, $end] = [$from->copy()->utc(), $from->copy()->endOfMonth()->utc()];
        $entries = DueEntry::query()->where('customer_id', $customer->id)->orderBy('occurred_at')->orderBy('id')->get();
        $before = (int) $entries->filter(fn ($e) => $e->occurred_at < $start)->sum('amount');
        $inside = $entries->filter(fn ($e) => $e->occurred_at >= $start && $e->occurred_at <= $end)->values();
        $sales = Sale::query()->with(['items', 'payments'])->whereIn('id', $inside->where('type', 'sale')->pluck('ref_id'))->get()->keyBy('id');

        return [
            'month' => $month, 'opening' => $before, 'taken' => (int) $inside->where('amount', '>', 0)->sum('amount'), 'paid' => -(int) $inside->where('amount', '<', 0)->sum('amount'), 'closing' => $before + (int) $inside->sum('amount'),
            'entries' => $inside->map(function (DueEntry $e) use ($sales) {
                $sale = $e->type === 'sale' ? $sales[$e->ref_id] ?? null : null;

                return ['type' => $e->type, 'at' => $e->occurred_at->toIso8601String(), 'amount' => $e->amount, 'note' => $e->note, 'memo_no' => $sale?->memo_no, 'total' => $sale?->total,
                    'items' => $sale?->items->map(fn ($i) => $i->only(['name_bn', 'name_en', 'unit_bn', 'unit_en', 'base', 'factor', 'qty', 'unit_price', 'total']))->all() ?? []];
            })->all(),
        ];
    }

    // ------------------------------------------------------------------ cheques

    /** The due or debt stays as it is until the bank has paid. */
    public function settleCheque(Cheque $cheque, string $status): Cheque
    {
        return DB::transaction(function () use ($cheque, $status) {
            $cheque = Cheque::query()->whereKey($cheque->id)->lockForUpdate()->firstOrFail();
            if ($cheque->status !== 'waiting') {
                return $cheque;
            }
            if ($status === 'cleared') {
                $ref = ['ref_type' => 'cheque', 'ref_id' => $cheque->id];
                $note = "{$cheque->bank} {$cheque->number}";
                $row = ['type' => $cheque->customer_id ? 'receive' : 'payment', 'amount' => -$cheque->amount, 'note' => $note, 'user_id' => Tenant::user()->id, 'occurred_at' => now()] + $ref;
                if ($cheque->customer_id !== null) {
                    Customer::query()->whereKey($cheque->customer_id)->lockForUpdate()->first()->touch();
                    DueEntry::create(['customer_id' => $cheque->customer_id] + $row);
                    $this->cash->post('bank', 'due', $cheque->amount, $ref + ['note' => $note]);
                } else {
                    SupplierEntry::create(['supplier_id' => $cheque->supplier_id] + $row);
                    $this->cash->post('bank', 'purchase', -$cheque->amount, $ref + ['note' => $note]);
                }
            }
            $cheque->update(['status' => $status, 'settled_at' => now()]);
            Audit::log("cheque.$status", $cheque->number, ['amount' => $cheque->amount]);

            return $cheque;
        });
    }

    // ------------------------------------------------------------------ empties

    /** @param array{uuid: string, item_id: int, customer_id?: ?int, supplier_id?: ?int, qty: int, amount: int, note?: ?string} $data */
    public function deposit(array $data): void
    {
        DB::transaction(function () use ($data) {
            $customer = isset($data['customer_id']);
            ($customer ? Customer::query() : Supplier::query())->whereKey($customer ? $data['customer_id'] : $data['supplier_id'])->lockForUpdate()->firstOrFail();
            if (DepositEntry::query()->where('uuid', $data['uuid'])->exists()) {
                return;
            }
            $held = DepositEntry::query()->where('deposit_item_id', $data['item_id'])->where($customer ? 'customer_id' : 'supplier_id', $customer ? $data['customer_id'] : $data['supplier_id'])->selectRaw('coalesce(sum(qty), 0) as qty, coalesce(sum(amount), 0) as amount')->first();
            if ($held->qty + $data['qty'] < 0 || $held->amount + $data['amount'] < 0) {
                throw new DomainError('deposit_too_much', 'যত জমা আছে তার বেশি ফেরত লেখা হয়েছে।', 'More comes back than was given.');
            }
            $entry = DepositEntry::create(['uuid' => $data['uuid'], 'deposit_item_id' => $data['item_id'], 'customer_id' => $data['customer_id'] ?? null, 'supplier_id' => $data['supplier_id'] ?? null, 'qty' => $data['qty'], 'amount' => $data['amount'], 'note' => $data['note'] ?? null, 'user_id' => Tenant::user()->id, 'occurred_at' => now()]);
            // A customer's deposit comes into the drawer, ours to a supplier leaves it.
            $data['amount'] !== 0 && $this->cash->post('cash', 'deposit', $customer ? $data['amount'] : -$data['amount'], ['ref_type' => 'deposit_entry', 'ref_id' => $entry->id]);
        });
    }
}
