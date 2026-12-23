<?php

namespace App\Domain;

use App\Models\Delivery;
use App\Models\Sale;
use App\Support\Audit;
use Illuminate\Support\Facades\DB;

/** Bills that go to the customer's door. Money on delivery is in no drawer until the rider brings it. */
class Deliveries
{
    public function __construct(private CashBook $cash) {}

    public function add(Sale $sale, array $data, int $cod): Delivery
    {
        return Delivery::create(['sale_id' => $sale->id, 'cod' => $cod, 'charge' => $data['charge'] ?? 0] + collect($data)->only(['name', 'phone', 'address', 'note'])->all());
    }

    public function send(int $id, ?string $rider): void
    {
        $this->change($id, ['waiting', 'out'], fn (Delivery $d) => $d->update(['status' => 'out', 'rider' => $rider]));
    }

    /** The rider is back: the money of the bill and the delivery charge go into one account. */
    public function done(int $id, string $account): void
    {
        $this->change($id, ['waiting', 'out'], function (Delivery $d) use ($account) {
            $ref = ['ref_type' => 'sale', 'ref_id' => $d->sale_id];
            $d->cod > 0 && $this->cash->post($account, 'cod', $d->cod, $ref);
            $d->charge > 0 && $this->cash->post($account, 'delivery_charge', $d->charge, $ref);
            $d->update(['status' => 'done', 'paid_to' => $d->cod + $d->charge > 0 ? $account : null, 'done_at' => now()]);
        });
    }

    /** The customer did not take it: the whole bill is cancelled and the goods are back on the shelf. */
    public function back(int $id, string $reason, Sales $sales): void
    {
        $this->change($id, ['waiting', 'out'], function (Delivery $d) use ($reason, $sales) {
            $sales->void($d->sale, $reason);
        });
    }

    /** Called by Sales::void in its transaction. */
    public function cancelled(Sale $sale): void
    {
        $d = Delivery::query()->where('sale_id', $sale->id)->lockForUpdate()->first();
        if ($d === null) {
            return;
        }
        if ($d->status === 'done' && $d->cod > 0) {
            $this->cash->post($d->paid_to, 'sale_void', -$d->cod, ['ref_type' => 'sale', 'ref_id' => $sale->id]);
        }
        $d->update(['status' => 'back', 'done_at' => $d->done_at ?? now()]);
    }

    private function change(int $id, array $from, callable $do): void
    {
        DB::transaction(function () use ($id, $from, $do) {
            $d = Delivery::query()->whereKey($id)->lockForUpdate()->firstOrFail();
            if (! in_array($d->status, $from, true)) {
                throw new DomainError('delivery_closed', 'এই ডেলিভারির হিসাব আগেই শেষ হয়েছে।', 'This delivery is finished already.');
            }
            $do($d);
            Audit::log('delivery.'.$d->refresh()->status, $d->sale->memo_no);
        }, 3);
    }
}
