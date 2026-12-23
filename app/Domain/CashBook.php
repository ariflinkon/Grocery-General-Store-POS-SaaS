<?php

namespace App\Domain;

use App\Models\CashEntry;
use App\Models\CashSession;
use App\Support\Tenant;
use DateTimeInterface;
use Illuminate\Support\Facades\DB;

/** The drawer and the mobile accounts. A session runs from one count of the drawer to the next. */
class CashBook
{
    public const ACCOUNTS = ['cash', 'bkash', 'nagad', 'rocket', 'card', 'bank'];

    /** Types that lower the profit. */
    public const SPENT = ['expense', 'mfs_charge'];

    /** Types that raise it beside the bills. */
    public const EARNED = ['delivery_charge'];

    /** Entries a person makes by hand: type => sign. */
    public const MANUAL = ['expense' => -1, 'owner_out' => -1, 'owner_in' => 1];

    public function post(string $account, string $type, int $amount, array $ref = [], ?DateTimeInterface $at = null): CashEntry
    {
        $at ??= now();

        return CashEntry::create([
            'uuid' => $ref['uuid'] ?? null, 'branch_id' => Tenant::branchId(), 'cash_session_id' => $account === 'cash' ? $this->sessionAt($at)->id : null,
            'account' => $account, 'type' => $type, 'amount' => $amount, 'ref_type' => $ref['ref_type'] ?? null, 'ref_id' => $ref['ref_id'] ?? null,
            'note' => $ref['note'] ?? null, 'category' => $ref['category'] ?? null, 'user_id' => Tenant::user()->id, 'occurred_at' => $at,
        ]);
    }

    public function current(): ?CashSession
    {
        return CashSession::query()->where('branch_id', Tenant::branchId())->whereNull('closed_at')->latest('id')->first();
    }

    public function open(int $opening): CashSession
    {
        if ($this->current() !== null) {
            throw new DomainError('cash_already_open', 'ক্যাশ আগে থেকেই খোলা আছে।', 'The cash drawer is already open.');
        }

        return CashSession::create(['branch_id' => Tenant::branchId(), 'opened_by' => Tenant::user()->id, 'opening' => $opening, 'opened_at' => now()]);
    }

    /** What must be in the drawer. Counts bills that arrived late too. */
    public function expected(CashSession $session): int
    {
        return $session->opening + (int) CashEntry::query()->where(['cash_session_id' => $session->id, 'account' => 'cash'])->sum('amount');
    }

    public function close(int $counted, ?string $note, ?array $notes = null): CashSession
    {
        $session = $this->current() ?? throw new DomainError('cash_not_open', 'এখন কোনো ক্যাশ খোলা নেই।', 'No cash drawer is open.');
        $session->update(['counted' => $counted, 'expected' => $this->expected($session), 'note' => $note, 'notes' => $notes, 'closed_by' => Tenant::user()->id, 'closed_at' => now()]);

        return $session;
    }

    /** Between the drawer, mobile accounts and the bank. What the operator keeps for it is a cost of the shop. */
    public function transfer(array $data): void
    {
        DB::transaction(function () use ($data) {
            $this->once($data['uuid'], function () use ($data) {
                $out = $this->post($data['from'], 'transfer_out', -$data['amount'], ['uuid' => $data['uuid'], 'note' => $data['note'] ?? null]);
                $ref = ['ref_type' => 'cash_entry', 'ref_id' => $out->id, 'note' => $data['note'] ?? null];
                $this->post($data['to'], 'transfer_in', $data['amount'], $ref);
                ($data['fee'] ?? 0) > 0 && $this->post($data['from'], 'mfs_charge', -$data['fee'], $ref);
            });
        });
    }

    /** The app of the bank or operator shows another balance: the difference is written down, not hidden. */
    public function adjust(string $account, int $balance, string $uuid): void
    {
        $this->once($uuid, function () use ($account, $balance, $uuid) {
            $difference = $balance - ($this->balances()[$account] ?? 0);
            $difference !== 0 && $this->post($account, 'adjust', $difference, ['uuid' => $uuid]);
        });
    }

    /** @return array<string, int> what is in each account except the drawer */
    public function balances(): array
    {
        $sums = CashEntry::query()->where('account', '!=', 'cash')->groupBy('account')->selectRaw('account, sum(amount) as total')->pluck('total', 'account');

        return collect(self::ACCOUNTS)->reject(fn ($a) => $a === 'cash')->mapWithKeys(fn ($a) => [$a => (int) ($sums[$a] ?? 0)])->all();
    }

    public function once(string $uuid, callable $do): void
    {
        CashEntry::query()->where('uuid', $uuid)->exists() || $do();
    }

    /** What stayed in the drawer at the last count is what the next session starts with. */
    public function lastCounted(): int
    {
        return (int) CashSession::query()->where('branch_id', Tenant::branchId())->whereNotNull('closed_at')->latest('id')->value('counted');
    }

    /** A bill made offline before the count belongs to the session it was made in, also when it arrives after the count. */
    private function sessionAt(DateTimeInterface $at): CashSession
    {
        $own = CashSession::query()->where('branch_id', Tenant::branchId())->where('opened_at', '<=', $at)
            ->where(fn ($q) => $q->whereNull('closed_at')->orWhere('closed_at', '>=', $at))->latest('id')->first();

        return $own ?? $this->current() ?? CashSession::create(['branch_id' => Tenant::branchId(), 'opened_by' => Tenant::user()->id, 'opening' => $this->lastCounted(), 'opened_at' => $at]);
    }
}
