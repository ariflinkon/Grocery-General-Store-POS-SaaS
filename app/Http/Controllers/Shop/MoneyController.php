<?php

namespace App\Http\Controllers\Shop;

use App\Domain\CashBook;
use App\Domain\DomainError;
use App\Domain\StockLedger;
use App\Http\Controllers\Controller;
use App\Http\Present;
use App\Models\CashEntry;
use App\Models\CashSession;
use App\Models\Customer;
use App\Models\DueEntry;
use App\Models\Sale;
use App\Models\SaleReturn;
use App\Models\StockMovement;
use App\Support\Audit;
use App\Support\Tenant;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/** Dues, the cash drawer and the numbers of the day. */
class MoneyController extends Controller
{
    // ------------------------------------------------------------------ dues

    public function customer(int $id)
    {
        $c = Customer::query()->findOrFail($id);
        $entries = DueEntry::query()->where('customer_id', $c->id)->orderBy('occurred_at')->orderBy('id')->get();
        $memos = Sale::query()->whereIn('id', $entries->where('ref_type', 'sale')->pluck('ref_id'))->pluck('memo_no', 'id');
        $balance = 0;

        return ['customer' => Present::customer($c, (int) $entries->sum('amount')), 'entries' => $entries->map(function (DueEntry $e) use (&$balance, $memos) {
            $balance += $e->amount;

            return ['id' => $e->id, 'type' => $e->type, 'amount' => $e->amount, 'balance' => $balance, 'memo_no' => $e->ref_type === 'sale' ? $memos[$e->ref_id] ?? null : null, 'note' => $e->note, 'at' => $e->occurred_at->toIso8601String()];
        })];
    }

    public function saveCustomer(Request $request)
    {
        $data = $request->validate(['uuid' => 'required|uuid', 'name' => 'required|string|max:120', 'phone' => 'nullable|string|max:20', 'address' => 'nullable|string|max:190', 'tier' => 'in:retail,wholesale', 'due_date' => 'nullable|date_format:Y-m-d', 'opening_due' => 'nullable|integer|min:0']);
        $customer = DB::transaction(function () use ($data) {
            $customer = Customer::query()->updateOrCreate(['uuid' => $data['uuid']], collect($data)->except(['uuid', 'opening_due'])->all());
            if ($customer->wasRecentlyCreated && ($data['opening_due'] ?? 0) > 0) {
                DueEntry::create(['customer_id' => $customer->id, 'type' => 'opening', 'amount' => $data['opening_due'], 'user_id' => Tenant::user()->id, 'occurred_at' => now()]);
            }

            return $customer->refresh();
        });

        return ['customer' => Present::customer($customer, (int) DueEntry::query()->where('customer_id', $customer->id)->sum('amount'))];
    }

    public function receive(Request $request, int $id, CashBook $cash)
    {
        $data = $request->validate(['uuid' => 'required|uuid', 'amount' => 'required|integer|min:1', 'method' => 'required|in:cash,bkash,nagad,rocket,card', 'note' => 'nullable|string|max:190', 'due_date' => 'nullable|date_format:Y-m-d']);

        return DB::transaction(function () use ($data, $id, $cash) {
            $customer = Customer::query()->whereKey($id)->lockForUpdate()->firstOrFail();
            $due = fn () => (int) DueEntry::query()->where('customer_id', $customer->id)->sum('amount');
            if (! DueEntry::query()->where('uuid', $data['uuid'])->exists()) {
                if ($data['amount'] > $due()) {
                    throw new DomainError('more_than_due', 'বাকির চেয়ে বেশি টাকা লেখা হয়েছে।', 'This is more than the customer owes.');
                }
                $entry = DueEntry::create(['uuid' => $data['uuid'], 'customer_id' => $customer->id, 'type' => 'receive', 'amount' => -$data['amount'], 'note' => $data['note'] ?? null, 'user_id' => Tenant::user()->id, 'occurred_at' => now()]);
                $cash->post($data['method'], 'due', $data['amount'], ['ref_type' => 'due_entry', 'ref_id' => $entry->id]);
                array_key_exists('due_date', $data) && $customer->update(['due_date' => $data['due_date']]);
            }

            return ['customer' => Present::customer($customer, $due())];
        });
    }

    // ------------------------------------------------------------------ drawer

    public function cash(CashBook $cash)
    {
        $session = $cash->current();

        return [
            'session' => $session === null ? null : $this->session($session, $cash) + ['entries' => CashEntry::query()->where(['cash_session_id' => $session->id, 'account' => 'cash'])->latest('id')->limit(100)->get()
                ->map(fn (CashEntry $e) => ['id' => $e->id, 'type' => $e->type, 'amount' => $e->amount, 'note' => $e->note, 'at' => $e->occurred_at->toIso8601String()])],
            'last_counted' => $cash->lastCounted(),
            'closed' => CashSession::query()->whereNotNull('closed_at')->latest('id')->limit(15)->get()->map(fn (CashSession $s) => $this->session($s, $cash)),
        ];
    }

    public function openCash(Request $request, CashBook $cash)
    {
        $cash->open((int) $request->validate(['opening' => 'required|integer|min:0'])['opening']);

        return $this->cash($cash);
    }

    public function cashEntry(Request $request, CashBook $cash)
    {
        $data = $request->validate(['uuid' => 'required|uuid', 'type' => 'required|in:'.implode(',', array_keys(CashBook::MANUAL)), 'amount' => 'required|integer|min:1', 'note' => 'nullable|string|max:190']);
        if (! CashEntry::query()->where('uuid', $data['uuid'])->exists()) {
            $cash->post('cash', $data['type'], CashBook::MANUAL[$data['type']] * $data['amount'], ['uuid' => $data['uuid'], 'note' => $data['note'] ?? null]);
        }

        return $this->cash($cash);
    }

    public function closeCash(Request $request, CashBook $cash)
    {
        $data = $request->validate(['counted' => 'required|integer|min:0', 'note' => 'nullable|string|max:190']);
        $session = $cash->close($data['counted'], $data['note'] ?? null);
        Audit::log('cash.close', null, ['counted' => $session->counted, 'expected' => $session->expected]);

        return ['closed' => $this->session($session, $cash)];
    }

    private function session(CashSession $s, CashBook $cash): array
    {
        $by = CashEntry::query()->where(['cash_session_id' => $s->id, 'account' => 'cash'])->groupBy('type')->selectRaw('type, sum(amount) as total')->pluck('total', 'type')->map(fn ($v) => (int) $v);
        $expected = $cash->expected($s);

        return ['id' => $s->id, 'opening' => $s->opening, 'opened_at' => $s->opened_at->toIso8601String(), 'closed_at' => $s->closed_at?->toIso8601String(), 'by_type' => $by, 'expected' => $expected,
            'counted' => $s->counted, 'difference' => $s->counted === null ? null : $s->counted - $expected, 'late' => $s->expected === null ? 0 : $expected - $s->expected];
    }

    // ------------------------------------------------------------------ numbers

    public function dashboard()
    {
        $today = now('Asia/Dhaka')->startOfDay();
        $from = $today->copy()->utc();
        $sales = Sale::query()->where('status', 'active')->where('sold_at', '>=', $from);
        Tenant::user()->allows('reports') || $sales->where('user_id', Tenant::user()->id);
        $out = ['bills' => (clone $sales)->count(), 'sold' => (int) $sales->sum('total')];
        if (Tenant::user()->allows('reports')) {
            $day = $this->days($today, $today)[0];
            $out += ['net' => $day['net'], 'profit' => $day['profit'], 'due_given' => $day['due_given'], 'due_received' => $day['due_received'], 'due_total' => (int) DueEntry::query()->sum('amount')];
            $hours = Sale::query()->where('status', 'active')->where('sold_at', '>=', $from)->get(['sold_at', 'total'])->groupBy(fn (Sale $s) => (int) $s->sold_at->copy()->setTimezone('Asia/Dhaka')->format('G'))->map->sum('total');
            $out['hours'] = array_map(fn (int $h) => (int) ($hours[$h] ?? 0), range(0, 23));
        }

        return $out;
    }

    public function report(Request $request)
    {
        $data = $request->validate(['from' => 'required|date_format:Y-m-d', 'to' => 'required|date_format:Y-m-d|after_or_equal:from']);
        [$from, $to] = [Carbon::parse($data['from'], 'Asia/Dhaka'), Carbon::parse($data['to'], 'Asia/Dhaka')];
        if ($from->diffInDays($to) > 92) {
            throw new DomainError('range_too_long', 'একবারে সর্বোচ্চ ৩ মাস দেখা যায়।', 'At most three months at a time.');
        }

        return ['days' => $this->days($from, $to)];
    }

    /** @return list<array<string, mixed>> one row per day in Dhaka. Profit is sales less returns, real batch cost, losses and expenses. */
    private function days(Carbon $from, Carbon $to): array
    {
        $range = [$from->copy()->startOfDay()->utc(), $to->copy()->endOfDay()->utc()];
        $day = fn ($at) => $at->copy()->setTimezone('Asia/Dhaka')->toDateString();
        $sales = Sale::query()->where('status', 'active')->whereBetween('sold_at', $range)->get(['sold_at', 'total'])->groupBy(fn ($s) => $day($s->sold_at));
        $returns = SaleReturn::query()->whereBetween('created_at', $range)->get(['created_at', 'amount'])->groupBy(fn ($r) => $day($r->created_at));
        $moves = StockMovement::query()->whereBetween('occurred_at', $range)->whereIn('type', [...StockLedger::SOLD, ...StockLedger::LOST])->get(['occurred_at', 'type', 'cost'])->groupBy(fn ($m) => $day($m->occurred_at));
        $dues = DueEntry::query()->whereBetween('occurred_at', $range)->whereIn('type', ['sale', 'sale_void', 'receive'])->get(['occurred_at', 'type', 'amount'])->groupBy(fn ($d) => $day($d->occurred_at));
        $spent = CashEntry::query()->whereBetween('occurred_at', $range)->where('type', 'expense')->get(['occurred_at', 'amount'])->groupBy(fn ($e) => $day($e->occurred_at));
        $rows = [];
        for ($d = $from->copy()->startOfDay(); $d <= $to; $d->addDay()) {
            $key = $d->toDateString();
            $m = $moves[$key] ?? collect();
            $sold = (int) ($sales[$key] ?? collect())->sum('total');
            $back = (int) ($returns[$key] ?? collect())->sum('amount');
            $cost = -(int) $m->whereIn('type', StockLedger::SOLD)->sum('cost');
            $lost = -(int) $m->whereIn('type', StockLedger::LOST)->sum('cost');
            $expense = -(int) ($spent[$key] ?? collect())->sum('amount');
            $du = $dues[$key] ?? collect();
            $rows[] = ['date' => $key, 'bills' => count($sales[$key] ?? []), 'sold' => $sold, 'returned' => $back, 'net' => $sold - $back, 'cost' => $cost, 'lost' => $lost, 'expense' => $expense, 'profit' => $sold - $back - $cost - $lost - $expense,
                'due_given' => (int) $du->where('type', '!=', 'receive')->sum('amount'), 'due_received' => -(int) $du->where('type', 'receive')->sum('amount')];
        }

        return $rows;
    }
}
