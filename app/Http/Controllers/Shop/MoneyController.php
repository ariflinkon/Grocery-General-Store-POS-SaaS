<?php

namespace App\Http\Controllers\Shop;

use App\Domain\CashBook;
use App\Domain\DomainError;
use App\Domain\StockLedger;
use App\Http\Controllers\Controller;
use App\Models\CashEntry;
use App\Models\CashSession;
use App\Models\DueEntry;
use App\Models\Sale;
use App\Models\SaleReturn;
use App\Models\StockMovement;
use App\Models\SupplierClaim;
use App\Support\Audit;
use App\Support\Tenant;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

/** The cash drawer, the accounts beside it and the numbers of the day. */
class MoneyController extends Controller
{
    // ------------------------------------------------------------------ drawer

    public function cash(CashBook $cash)
    {
        $session = $cash->current();

        return [
            'session' => $session === null ? null : $this->session($session, $cash) + ['entries' => CashEntry::query()->where(['cash_session_id' => $session->id, 'account' => 'cash'])->latest('id')->limit(100)->get()
                ->map(fn (CashEntry $e) => ['id' => $e->id, 'type' => $e->type, 'amount' => $e->amount, 'category' => $e->category, 'note' => $e->note, 'at' => $e->occurred_at->toIso8601String()])],
            'last_counted' => $cash->lastCounted(),
            'accounts' => Tenant::user()->allows('approve') ? $cash->balances() : null,
            'closed' => CashSession::query()->with(['opener', 'closer'])->whereNotNull('closed_at')->latest('id')->limit(15)->get()->map(fn (CashSession $s) => $this->session($s, $cash)),
        ];
    }

    public function openCash(Request $request, CashBook $cash)
    {
        $cash->open((int) $request->validate(['opening' => 'required|integer|min:0'])['opening']);

        return $this->cash($cash);
    }

    public function cashEntry(Request $request, CashBook $cash)
    {
        $data = $request->validate(['uuid' => 'required|uuid', 'type' => 'required|in:'.implode(',', array_keys(CashBook::MANUAL)), 'account' => 'in:'.implode(',', CashBook::ACCOUNTS), 'amount' => 'required|integer|min:1', 'category' => 'nullable|string|max:40', 'note' => 'nullable|string|max:190']);
        $account = $data['account'] ?? 'cash';
        if ($account !== 'cash' && ! Tenant::user()->allows('approve')) {
            throw new DomainError('not_allowed', 'এই কাজের অনুমতি আপনার নেই।', 'You are not allowed to do this.', 403);
        }
        $cash->once($data['uuid'], fn () => $cash->post($account, $data['type'], CashBook::MANUAL[$data['type']] * $data['amount'], ['uuid' => $data['uuid'], 'category' => $data['category'] ?? null, 'note' => $data['note'] ?? null]));

        return $this->cash($cash);
    }

    public function transfer(Request $request, CashBook $cash)
    {
        $accounts = implode(',', CashBook::ACCOUNTS);
        $cash->transfer($request->validate(['uuid' => 'required|uuid', 'from' => "required|in:$accounts", 'to' => "required|in:$accounts|different:from", 'amount' => 'required|integer|min:1', 'fee' => 'nullable|integer|min:0', 'note' => 'nullable|string|max:190']));

        return $this->cash($cash);
    }

    public function adjust(Request $request, CashBook $cash)
    {
        $data = $request->validate(['uuid' => 'required|uuid', 'account' => 'required|in:bkash,nagad,rocket,card,bank', 'balance' => 'required|integer|min:0']);
        $cash->adjust($data['account'], (int) $data['balance'], $data['uuid']);
        Audit::log('account.adjust', $data['account'], ['balance' => (int) $data['balance']]);

        return $this->cash($cash);
    }

    /** One account, newest first. */
    public function account(string $account)
    {
        return ['entries' => CashEntry::query()->where('account', $account)->orderByDesc('occurred_at')->orderByDesc('id')->limit(200)->get()
            ->map(fn (CashEntry $e) => ['id' => $e->id, 'type' => $e->type, 'amount' => $e->amount, 'category' => $e->category, 'note' => $e->note, 'at' => $e->occurred_at->toIso8601String()])];
    }

    public function closeCash(Request $request, CashBook $cash)
    {
        $data = $request->validate(['counted' => 'required|integer|min:0', 'note' => 'nullable|string|max:190', 'notes' => 'nullable|array', 'notes.*' => 'integer|min:0|max:100000']);
        $session = $cash->close($data['counted'], $data['note'] ?? null, $data['notes'] ?? null);
        Audit::log('cash.close', null, ['counted' => $session->counted, 'expected' => $session->expected]);

        return ['closed' => $this->session($session, $cash)];
    }

    private function session(CashSession $s, CashBook $cash): array
    {
        $by = CashEntry::query()->where(['cash_session_id' => $s->id, 'account' => 'cash'])->groupBy('type')->selectRaw('type, sum(amount) as total')->pluck('total', 'type')->map(fn ($v) => (int) $v);
        $expected = $cash->expected($s);

        $sellers = CashEntry::query()->where(['cash_session_id' => $s->id, 'account' => 'cash', 'type' => 'sale'])->join('users', 'users.id', '=', 'cash_entries.user_id')->groupBy('users.id', 'users.name')->selectRaw('users.name, sum(cash_entries.amount) as total')->get();

        return ['id' => $s->id, 'opened_by' => $s->opener?->name, 'closed_by' => $s->closer?->name, 'note' => $s->note, 'sellers' => $sellers->map(fn ($r) => ['name' => $r->name, 'total' => (int) $r->total]), 'opening' => $s->opening, 'opened_at' => $s->opened_at->toIso8601String(), 'closed_at' => $s->closed_at?->toIso8601String(), 'by_type' => $by, 'expected' => $expected,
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
        $spent = CashEntry::query()->whereBetween('occurred_at', $range)->whereIn('type', CashBook::SPENT)->get(['occurred_at', 'amount'])->groupBy(fn ($e) => $day($e->occurred_at));
        // Goods sent back to a supplier are a loss only as far as the supplier did not make them good.
        $claims = SupplierClaim::query()->whereBetween('settled_at', $range)->get(['settled_at', 'cost', 'settled_amount'])->groupBy(fn ($c) => $day($c->settled_at));
        $rows = [];
        for ($d = $from->copy()->startOfDay(); $d <= $to; $d->addDay()) {
            $key = $d->toDateString();
            $m = $moves[$key] ?? collect();
            $sold = (int) ($sales[$key] ?? collect())->sum('total');
            $back = (int) ($returns[$key] ?? collect())->sum('amount');
            $cost = -(int) $m->whereIn('type', StockLedger::SOLD)->sum('cost');
            $lost = -(int) $m->whereIn('type', StockLedger::LOST)->sum('cost') + (int) ($claims[$key] ?? collect())->sum(fn ($c) => $c->cost - $c->settled_amount);
            $expense = -(int) ($spent[$key] ?? collect())->sum('amount');
            $du = $dues[$key] ?? collect();
            $rows[] = ['date' => $key, 'bills' => count($sales[$key] ?? []), 'sold' => $sold, 'returned' => $back, 'net' => $sold - $back, 'cost' => $cost, 'lost' => $lost, 'expense' => $expense, 'profit' => $sold - $back - $cost - $lost - $expense,
                'due_given' => (int) $du->where('type', '!=', 'receive')->sum('amount'), 'due_received' => -(int) $du->where('type', 'receive')->sum('amount')];
        }

        return $rows;
    }
}
