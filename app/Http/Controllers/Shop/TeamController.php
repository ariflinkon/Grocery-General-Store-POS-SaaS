<?php

namespace App\Http\Controllers\Shop;

use App\Domain\CashBook;
use App\Domain\DomainError;
use App\Http\Controllers\Controller;
use App\Models\Attendance;
use App\Models\PayEntry;
use App\Models\User;
use App\Models\Worker;
use App\Support\Audit;
use App\Support\Tenant;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/** Who came, and who is owed how much. A worker needs no login. */
class TeamController extends Controller
{
    public function index(Request $request)
    {
        $month = $request->validate(['month' => 'nullable|date_format:Y-m'])['month'] ?? now('Asia/Dhaka')->format('Y-m');
        $days = Attendance::query()->where('day', '>=', "$month-01")->where('day', '<=', Carbon::parse("$month-01")->endOfMonth()->toDateString())->get()->groupBy('worker_id');
        $owed = PayEntry::query()->groupBy('worker_id')->selectRaw('worker_id, sum(amount) as n')->pluck('n', 'worker_id');
        $earned = PayEntry::query()->where(['type' => 'earned', 'month' => $month])->groupBy('worker_id')->selectRaw('worker_id, sum(amount) as n')->pluck('n', 'worker_id');

        return ['month' => $month, 'workers' => Worker::query()->orderByDesc('active')->orderBy('id')->get()->map(fn (Worker $w) => ['id' => $w->id, 'name' => $w->name, 'phone' => $w->phone, 'salary' => $w->salary, 'joined_on' => $w->joined_on?->format('Y-m-d'), 'active' => $w->active, 'user_id' => $w->user_id,
            'owed' => (int) ($owed[$w->id] ?? 0), 'earned' => isset($earned[$w->id]) ? (int) $earned[$w->id] : null,
            'days' => ($days[$w->id] ?? collect())->mapWithKeys(fn (Attendance $a) => [$a->day => ['status' => $a->status, 'in' => $a->in_at?->toIso8601String(), 'out' => $a->out_at?->toIso8601String()]])->all() ?: (object) []])];
    }

    public function save(Request $request)
    {
        $data = $request->validate(['id' => 'nullable|integer', 'name' => 'required|string|max:120', 'phone' => 'nullable|string|max:20', 'salary' => 'required|integer|min:0|max:100000000', 'joined_on' => 'nullable|date_format:Y-m-d', 'active' => 'boolean', 'user_id' => 'nullable|integer']);
        if (isset($data['user_id'])) {
            User::query()->where('shop_id', Tenant::id())->findOrFail($data['user_id']);
        }
        $worker = isset($data['id']) ? Worker::query()->findOrFail($data['id']) : new Worker;
        $worker->fill(collect($data)->except('id')->all())->save();
        Audit::log('worker.save', $worker->name, ['salary' => $worker->salary]);

        return $this->index($request);
    }

    /** For everybody on one day at once. */
    public function mark(Request $request)
    {
        $data = $request->validate(['day' => 'required|date_format:Y-m-d|before_or_equal:'.now('Asia/Dhaka')->toDateString(), 'rows' => 'required|array|list|max:200', 'rows.*.worker_id' => 'required|integer', 'rows.*.status' => 'nullable|in:here,half,leave,absent']);
        DB::transaction(function () use ($data) {
            foreach ($data['rows'] as $row) {
                $worker = Worker::query()->findOrFail($row['worker_id']);
                $key = ['worker_id' => $worker->id, 'day' => $data['day']];
                ($row['status'] ?? null) === null ? Attendance::query()->where($key)->delete() : Attendance::query()->updateOrCreate($key, ['status' => $row['status'], 'user_id' => Tenant::user()->id]);
            }
        });

        return $this->index($request);
    }

    /** Somebody with a login says that they came, or that they go. The server's clock counts. */
    public function clock(Request $request)
    {
        $data = $request->validate(['go' => 'boolean']);
        $worker = Worker::query()->where(['user_id' => Tenant::user()->id, 'active' => true])->first();
        if ($worker === null) {
            return ['worker' => null];
        }
        $key = ['worker_id' => $worker->id, 'day' => now('Asia/Dhaka')->toDateString()];
        if ($request->isMethod('post')) {
            $today = Attendance::query()->firstOrCreate($key, ['status' => 'here', 'in_at' => now(), 'user_id' => Tenant::user()->id]);
            ($data['go'] ?? false) && $today->update(['out_at' => now()]);
        }
        $today = Attendance::query()->where($key)->first();

        return ['worker' => ['name' => $worker->name, 'in' => $today?->in_at?->toIso8601String(), 'out' => $today?->out_at?->toIso8601String()]];
    }

    public function worker(int $id)
    {
        $worker = Worker::query()->findOrFail($id);
        $sum = 0;

        return ['entries' => PayEntry::query()->where('worker_id', $worker->id)->orderBy('id')->get()->map(function (PayEntry $e) use (&$sum) {
            $sum += $e->amount;

            return ['id' => $e->id, 'type' => $e->type, 'month' => $e->month, 'amount' => $e->amount, 'balance' => $sum, 'note' => $e->note, 'at' => $e->created_at->toIso8601String()];
        })];
    }

    /** earned: the month's salary, once a month. paid: money handed over, also in advance; it is an expense of the day it is paid. */
    public function pay(Request $request, int $id, CashBook $cash)
    {
        $data = $request->validate(['uuid' => 'required|uuid', 'type' => 'required|in:earned,paid', 'amount' => 'required|integer|min:1|max:1000000000', 'month' => 'nullable|required_if:type,earned|nullable|date_format:Y-m', 'account' => 'nullable|required_if:type,paid|in:'.implode(',', CashBook::ACCOUNTS), 'note' => 'nullable|string|max:190']);
        DB::transaction(function () use ($id, $data, $cash) {
            $worker = Worker::query()->whereKey($id)->lockForUpdate()->firstOrFail();
            if (PayEntry::query()->where('uuid', $data['uuid'])->exists()) {
                return;
            }
            if ($data['type'] === 'earned' && PayEntry::query()->where(['worker_id' => $id, 'type' => 'earned', 'month' => $data['month']])->exists()) {
                throw new DomainError('month_done', 'এই মাসের বেতন আগেই ধরা হয়েছে।', 'The salary of this month is written already.');
            }
            $entry = PayEntry::create(['uuid' => $data['uuid'], 'worker_id' => $id, 'type' => $data['type'], 'month' => $data['month'] ?? null, 'amount' => $data['type'] === 'earned' ? $data['amount'] : -$data['amount'], 'note' => $data['note'] ?? null, 'user_id' => Tenant::user()->id]);
            $data['type'] === 'paid' && $cash->post($data['account'], 'expense', -$data['amount'], ['ref_type' => 'pay_entry', 'ref_id' => $entry->id, 'category' => 'বেতন', 'note' => $worker->name]);
            Audit::log('worker.'.$data['type'], $worker->name, ['amount' => $data['amount']]);
        });

        return $this->worker($id);
    }
}
