<?php

namespace App\Http\Controllers\Shop;

use App\Domain\CashBook;
use App\Domain\DomainError;
use App\Domain\Reports;
use App\Http\Controllers\Controller;
use App\Models\CashEntry;
use App\Models\CashSession;
use App\Models\Delivery;
use App\Models\DueEntry;
use App\Models\Notice;
use App\Models\Sale;
use App\Services\Notices;
use App\Support\Audit;
use App\Support\Show;
use App\Support\Tenant;
use Illuminate\Http\Request;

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

    public function closeCash(Request $request, CashBook $cash, Notices $notices)
    {
        $data = $request->validate(['counted' => 'required|integer|min:0', 'note' => 'nullable|string|max:190', 'notes' => 'nullable|array', 'notes.*' => 'integer|min:0|max:100000']);
        $session = $cash->close($data['counted'], $data['note'] ?? null, $data['notes'] ?? null);
        Audit::log('cash.close', null, ['counted' => $session->counted, 'expected' => $session->expected]);
        $gap = $session->counted - $session->expected;
        $gap !== 0 && $notices->byStaff('cash', Show::pair(fn (Show $s) => $s->t('ক্যাশে ', 'Cash ').$s->taka(abs($gap)).($gap < 0 ? $s->t(' কম', ' short') : $s->t(' বেশি', ' over'))),
            Show::pair(fn (Show $s) => $s->t('গুনেছেন ', 'Counted by ').Tenant::user()->name.'. '.$s->t('থাকার কথা ', 'Expected ').$s->taka($session->expected).$s->t(', পাওয়া গেছে ', ', found ').$s->taka($session->counted)), 'cash');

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

    public function dashboard(Reports $reports)
    {
        $today = now('Asia/Dhaka')->startOfDay();
        $from = $today->copy()->utc();
        $sales = Sale::query()->where('status', 'active')->where('sold_at', '>=', $from);
        Tenant::user()->allows('reports') || $sales->where('user_id', Tenant::user()->id);
        $out = ['bills' => (clone $sales)->count(), 'sold' => (int) $sales->sum('total')];
        if (Tenant::user()->allows('reports')) {
            $day = $reports->profit($today, $today)[0];
            $out += ['net' => $day['net'], 'profit' => $day['profit'], 'due_given' => $day['due_given'], 'due_received' => $day['due_received'], 'due_total' => (int) DueEntry::query()->sum('amount')];
            $out['deliveries'] = Delivery::query()->whereIn('status', ['waiting', 'out'])->count();
            $out['notices'] = Notice::query()->where('id', '>', Tenant::user()->notices_seen)->count();
            $hours = Sale::query()->where('status', 'active')->where('sold_at', '>=', $from)->get(['sold_at', 'total'])->groupBy(fn (Sale $s) => (int) $s->sold_at->copy()->setTimezone('Asia/Dhaka')->format('G'))->map->sum('total');
            $out['hours'] = array_map(fn (int $h) => (int) ($hours[$h] ?? 0), range(0, 23));
        }

        return $out;
    }
}
