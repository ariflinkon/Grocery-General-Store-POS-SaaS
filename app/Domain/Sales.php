<?php

namespace App\Domain;

use App\Models\Customer;
use App\Models\Delivery;
use App\Models\Device;
use App\Models\DueEntry;
use App\Models\PriceLog;
use App\Models\Product;
use App\Models\ProductUnit;
use App\Models\Sale;
use App\Models\SaleItem;
use App\Models\SalePayment;
use App\Models\SaleReturn;
use App\Models\SaleReturnItem;
use App\Models\User;
use App\Services\Notices;
use App\Support\Audit;
use App\Support\Show;
use App\Support\Tenant;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Bills. A device makes them, also without internet, and sends them later; the server does every sum and every permission
 * again. The same UUID is stored once however often it arrives.
 */
class Sales
{
    public const METHODS = ['cash', 'bkash', 'nagad', 'rocket', 'card', 'due', 'exchange', 'points', 'cod'];

    /** Bills made before the subscription ended may still arrive for this long. */
    private const LATE_DAYS = 7;

    public function __construct(private StockLedger $stock, private CashBook $cash, private Points $points, private Deliveries $deliveries, private Notices $notices) {}

    /**
     * @param  array<string, mixed>  $data  validated by SaleController::RULES
     * @param  User  $seller  who made the bill; the person of the request may be a manager who approves it
     * @return array{sale: Sale, duplicate: bool}
     */
    public function record(array $data, Device $device, User $seller): array
    {
        return DB::transaction(function () use ($data, $device, $seller) {
            // One bill of a device at a time: a second copy of the same bill waits here and then finds the first.
            Device::query()->whereKey($device->id)->lockForUpdate()->first();
            if ($known = Sale::query()->where('uuid', $data['uuid'])->first()) {
                return ['sale' => $known, 'duplicate' => true];
            }
            $this->checkMemo($data['memo_no'], $device);
            $soldAt = Carbon::parse($data['sold_at'])->utc();
            $soldAt = $soldAt->isAfter(now()) ? now() : $soldAt;
            $this->checkAccess($soldAt);
            Period::check($soldAt);

            $products = $this->stock->lock(array_column($data['items'], 'product_id'));
            $units = ProductUnit::query()->whereIn('product_id', $products->keys())->get()->keyBy('id');
            $lines = array_map(fn (array $i) => $this->line($i, $units, $products, $data['tier']), $data['items']);
            $bill = $this->checkSums($data, $lines);
            // A manager's own bill needs nobody. A bill somebody else made is approved only on purpose.
            $person = Tenant::user();
            $approver = $person->allows('approve') && ($person->id === $seller->id || ($data['approve'] ?? false)) ? $person : null;
            $customer = $this->customer($data['customer'] ?? null);
            $lines = $this->offers($lines, $soldAt, $customer);
            $given = $this->discountGiven($data, $lines, $bill);
            $this->checkDiscount($given, $lines, $seller, $approver);
            $approver === null && $this->checkCredit($data['payments'], $customer);
            $exchange = $this->checkPayments($data, $bill['total'], $customer);
            $this->points->check($data['payments'], $customer);
            $vat = $this->vat($lines, $bill);

            $sale = Sale::create([
                'uuid' => $data['uuid'], 'branch_id' => $device->branch_id, 'device_id' => $device->id, 'memo_no' => $data['memo_no'], 'user_id' => $seller->id,
                'approved_by' => $approver !== null && $approver->id !== $seller->id ? $approver->id : null, 'customer_id' => $customer?->id, 'tier' => $data['tier'],
                'subtotal' => $bill['subtotal'], 'discount' => $data['discount'], 'rounding' => $bill['rounding'], 'total' => $bill['total'],
                'public_token' => $data['public_token'], 'sold_at' => $soldAt, 'vat' => $vat === null ? null : array_sum(array_column($vat, 'vat')), 'buyer_bin' => $data['buyer_bin'] ?? null,
            ]);
            $flags = [];
            foreach ($lines as $n => $line) {
                $product = $products[$line['unit']->product_id];
                $item = SaleItem::create([
                    'sale_id' => $sale->id, 'product_id' => $product->id, 'product_unit_id' => $line['unit']->id, 'name_bn' => $product->name_bn, 'name_en' => $product->name_en,
                    'unit_bn' => $line['unit']->name_bn, 'unit_en' => $line['unit']->name_en, 'base' => $product->base, 'factor' => $line['factor'], 'qty' => $line['qty'],
                    'unit_price' => $line['price'], 'by_amount' => $line['amount'] !== null, 'discount' => $line['discount'], 'total' => $bill['lines'][$n]['total'], 'net' => $bill['lines'][$n]['net'],
                    'offer_off' => $line['offer'], 'offer_id' => $line['offer'] > 0 ? $line['offer_id'] : null, 'vat_bp' => $vat[$n]['bp'] ?? null, 'vat' => $vat[$n]['vat'] ?? 0,
                ]);
                $taken = $this->stock->consume($product, $line['qty'], 'sale', ['ref_type' => 'sale', 'ref_id' => $sale->id, 'line_id' => $item->id, 'at' => $soldAt], allowShort: true);
                $flags['shortfall'] = ($flags['shortfall'] ?? false) || $taken['short'] > 0;
                $flags['over_mrp'] = ($flags['over_mrp'] ?? false) || $line['over_mrp'];
            }
            $flags = array_keys(array_filter($flags));
            $flags !== [] && $sale->update(['flags' => $flags]);
            $this->pay($sale, $data['payments'], $customer, $exchange, $soldAt);
            $this->points->forSale($sale, $data['payments']);
            isset($data['delivery']) && $this->deliveries->add($sale, $data['delivery'], (int) collect($data['payments'])->where('method', 'cod')->sum('amount'));
            $this->tellOwner($sale, $given, $seller);
            in_array('over_mrp', $flags, true) && Audit::log('sale.over_mrp', $sale->memo_no);

            return ['sale' => $sale, 'duplicate' => false];
        }, 3);
    }

    /** Cancels a whole bill. The bill stays, and every ledger gets a row that reverses it. */
    public function void(Sale $sale, string $reason): Sale
    {
        return DB::transaction(function () use ($sale, $reason) {
            $sale = Sale::query()->whereKey($sale->id)->lockForUpdate()->firstOrFail();
            if ($sale->status === 'void') {
                return $sale;
            }
            Period::check($sale->sold_at);
            if ($sale->returns()->exists() || $sale->payments()->where('method', 'exchange')->exists()) {
                throw new DomainError('void_has_return', 'এই বিলে ফেরত বা বদল আছে, তাই বাতিল করা যাবে না। বাকি মাল ফেরত নিন।', 'This bill has a return or an exchange, so it cannot be cancelled. Return the rest instead.');
            }
            $products = $this->stock->lock($sale->items->pluck('product_id'));
            $ref = ['ref_type' => 'sale', 'ref_id' => $sale->id];
            foreach ($sale->items as $item) {
                // On the day of the bill, so that day's sales and costs both drop.
                $this->stock->giveBack($products[$item->product_id], $item->id, $item->qty, 'sale_void', $ref + ['at' => $sale->sold_at]);
            }
            foreach ($sale->payments as $payment) {
                match ($payment->method) {
                    'due' => DueEntry::create(['customer_id' => $sale->customer_id, 'type' => 'sale_void', 'amount' => -$payment->amount, 'user_id' => Tenant::user()->id, 'occurred_at' => now()] + $ref),
                    'points', 'cod' => null,
                    default => $this->cash->post($payment->method, 'sale_void', -$payment->amount, $ref),
                };
            }
            $this->points->undo($sale);
            $this->deliveries->cancelled($sale);
            $sale->update(['status' => 'void', 'void_reason' => $reason, 'voided_by' => Tenant::user()->id, 'voided_at' => now()]);
            Audit::log('sale.void', $sale->memo_no, ['reason' => $reason, 'total' => $sale->total]);
            $this->notices->byStaff('void', Show::pair(fn (Show $s) => $s->t('বিল বাতিল: ', 'Bill cancelled: ').$sale->memo_no),
                Show::pair(fn (Show $s) => $s->taka($sale->total).', '.Tenant::user()->name.'. '.$s->t('কারণ: ', 'Reason: ').$reason), "bills/{$sale->id}");

            return $sale;
        }, 3);
    }

    /**
     * @param  array{uuid: string, method: string, reason?: ?string, items: list<array{sale_item_id: int, qty: int, damaged?: bool}>}  $data
     */
    public function takeBack(Sale $sale, array $data): SaleReturn
    {
        return DB::transaction(function () use ($sale, $data) {
            $sale = Sale::query()->whereKey($sale->id)->lockForUpdate()->firstOrFail();
            if ($known = SaleReturn::query()->where('uuid', $data['uuid'])->first()) {
                return $known;
            }
            if ($sale->status === 'void') {
                throw new DomainError('sale_is_void', 'এই বিল আগেই বাতিল হয়েছে।', 'This bill was cancelled already.');
            }
            if ($data['method'] === 'due' && $sale->customer_id === null) {
                throw new DomainError('due_needs_customer', 'বাকির খাতায় কমাতে হলে বিলে কাস্টমার থাকতে হবে।', 'The bill has no customer to reduce the due of.');
            }
            $open = Delivery::query()->where('sale_id', $sale->id)->whereIn('status', ['waiting', 'out'])->where('cod', '>', 0)->exists();
            if ($open) {
                throw new DomainError('delivery_open', 'আগে ডেলিভারির টাকার হিসাব শেষ করুন, তারপর ফেরত নিন।', 'Finish the money of the delivery first, then take goods back.');
            }
            $before = (int) SaleReturn::query()->where('sale_id', $sale->id)->sum('amount');
            $items = $sale->items->keyBy('id');
            $products = $this->stock->lock($sale->items->pluck('product_id'));
            $return = SaleReturn::create(['uuid' => $data['uuid'], 'branch_id' => Tenant::branchId(), 'sale_id' => $sale->id, 'user_id' => Tenant::user()->id, 'amount' => 0, 'method' => $data['method'], 'reason' => $data['reason'] ?? null]);
            $amount = 0;
            foreach ($data['items'] as $row) {
                $item = $items[$row['sale_item_id']] ?? throw new DomainError('item_not_in_bill', 'এই মাল এই বিলে নেই।', 'This item is not in the bill.');
                $had = (int) SaleReturnItem::query()->where('sale_item_id', $item->id)->sum('qty');
                if ($had + $row['qty'] > $item->qty) {
                    throw new DomainError('return_too_much', 'বিলে যত ছিল তার বেশি ফেরত নেওয়া যাবে না।', 'More than the bill had cannot come back.');
                }
                $part = Calc::refund($item->net, $item->qty, $had, $row['qty']);
                $damaged = (bool) ($row['damaged'] ?? false);
                SaleReturnItem::create(['sale_return_id' => $return->id, 'sale_item_id' => $item->id, 'qty' => $row['qty'], 'amount' => $part, 'damaged' => $damaged]);
                $ref = ['ref_type' => 'sale_return', 'ref_id' => $return->id];
                $product = $products[$item->product_id];
                $this->stock->giveBack($product, $item->id, $row['qty'], 'sale_return', $ref);
                // Goods that came back broken go straight out again as damage.
                $damaged && $this->stock->consume($product, $row['qty'], 'damage', $ref, allowShort: true);
                $amount += $part;
            }
            $byPoints = (int) $sale->payments()->where('method', 'points')->sum('amount');
            if ($byPoints > 0 && $before + $amount > $sale->total - $byPoints) {
                throw new DomainError('points_not_back', 'এই বিলের কিছু টাকা পয়েন্টে দেওয়া, তা নগদে ফেরত হয় না। পুরো বিল বাতিল করলে পয়েন্ট ফেরত যাবে।', 'Part of this bill was paid with points, which are not given back as money. Cancel the whole bill to give the points back.');
            }
            $return->update(['amount' => $amount]);
            $this->points->returned($sale, $return->id, $before, $amount);
            $ref = ['ref_type' => 'sale_return', 'ref_id' => $return->id];
            match ($data['method']) {
                'exchange' => null,   // becomes a payment of the next bill
                'due' => DueEntry::create(['customer_id' => $sale->customer_id, 'type' => 'return', 'amount' => -$amount, 'user_id' => Tenant::user()->id, 'occurred_at' => now()] + $ref),
                default => $this->cash->post($data['method'], 'refund', -$amount, $ref),
            };
            Audit::log('sale.return', $sale->memo_no, ['amount' => $amount, 'method' => $data['method']]);

            return $return;
        }, 3);
    }

    // ------------------------------------------------------------------ checks

    private function checkMemo(string $memo, Device $device): void
    {
        if (preg_match('/^'.preg_quote($device->code, '/').'-\d{1,9}$/', $memo) !== 1) {
            throw new DomainError('memo_of_other_device', 'মেমো নম্বরটি এই ডিভাইসের নয়।', 'The memo number belongs to another device.');
        }
        if (Sale::query()->where('memo_no', $memo)->exists()) {
            throw new DomainError('memo_taken', 'এই মেমো নম্বরে আগেই একটি বিল আছে।', 'There is a bill with this memo number already.', 409);
        }
    }

    private function checkAccess(Carbon $soldAt): void
    {
        $shop = Tenant::shop();
        $late = $shop->access_until !== null && now()->subDays(self::LATE_DAYS)->lte($shop->access_until);
        if (! $shop->writable() && ! ($late && $shop->writable($soldAt))) {
            throw new DomainError('access_ended', 'প্যাকেজের মেয়াদ শেষ। নতুন বিল করতে মেয়াদ বাড়ান।', 'The package has ended. Renew it to make new bills.', 402);
        }
    }

    /** @return array{unit: ProductUnit, product: Product, qty: int, price: int, factor: int, discount: int, offer: int, amount: ?int, list: ?int, over_mrp: bool, vat_bp: ?int} */
    private function line(array $item, Collection $units, Collection $products, string $tier): array
    {
        $unit = $units[$item['unit_id']] ?? null;
        if ($unit === null || $unit->product_id !== $item['product_id']) {
            throw new DomainError('unit_not_found', 'পণ্যের এই মাপটি পাওয়া যায়নি।', 'This unit of the product was not found.');
        }
        $amount = $item['amount'] ?? null;
        if ($amount !== null && ($item['unit_price'] === 0 || Calc::qtyForAmount($amount, $item['unit_price'], $unit->factor) !== $item['qty'])) {
            throw new DomainError('sums_differ', 'ওজন আর দামের হিসাব মিলছে না।', 'Weight and price do not match.');
        }
        $cap = collect([$unit->mrp, $unit->gov_price])->filter()->min();

        return ['unit' => $unit, 'product' => $products[$unit->product_id], 'offer' => $item['offer'] ?? 0, 'vat_bp' => $item['vat_bp'] ?? null, 'qty' => $item['qty'], 'price' => $item['unit_price'], 'factor' => $unit->factor, 'discount' => $item['discount'] ?? 0, 'amount' => $amount,
            'list' => $this->listPrice($unit, $item['unit_price'], $tier), 'over_mrp' => $cap !== null && $item['unit_price'] > $cap];
    }

    /** The price the shop has set. A device that was offline may still use one that was valid in the last month. */
    private function listPrice(ProductUnit $unit, int $charged, string $tier): ?int
    {
        $now = $tier === 'wholesale' ? ($unit->wholesale ?? $unit->retail) : $unit->retail;
        if ($now === $charged) {
            return $now;
        }
        $column = $tier === 'wholesale' && $unit->wholesale !== null ? 'wholesale' : 'retail';
        // The last price set before the window was still on the shelf when the window began.
        $before = PriceLog::query()->where('product_unit_id', $unit->id)->where('created_at', '<', now()->subDays(30))->latest('id')->value('id') ?? 0;
        $recent = PriceLog::query()->where('product_unit_id', $unit->id)->where('id', '>=', $before)->where($column, $charged)->exists();

        return $recent ? $charged : $now;
    }

    private function checkSums(array $data, array $lines): array
    {
        foreach ($lines as $line) {
            $gross = $line['amount'] ?? Calc::lineTotal($line['qty'], $line['price'], $line['factor']);
            if ($line['discount'] > $gross) {
                throw new DomainError('discount_too_big', 'ছাড় দামের চেয়ে বেশি।', 'The discount is more than the price.');
            }
        }
        // Any of the shop's ways of rounding: the device may not know yet that the setting changed.
        foreach (Calc::ROUND_TO as $roundTo) {
            $bill = Calc::bill($lines, $data['discount'], $roundTo);
            if ($bill['total'] >= 0 && $bill['subtotal'] >= $data['discount'] && $bill['rounding'] === $data['rounding'] && $bill['total'] === $data['total']) {
                return $bill;
            }
        }
        throw new DomainError('sums_differ', 'বিলের যোগফল মিলছে না।', 'The sums of the bill do not match.');
    }

    /** What a running offer gives is the shop's own decision and nobody's discount. The device says how much of it was an offer; more than the offer gives does not count as one. */
    private function offers(array $lines, Carbon $at, ?Customer $customer): array
    {
        if (array_sum(array_column($lines, 'offer')) === 0) {
            return $lines;
        }
        $found = Offers::apply(array_map(fn ($l) => ['product_id' => $l['product']->id, 'category' => $l['product']->category?->name_bn, 'qty' => $l['qty'], 'price' => $l['price'], 'factor' => $l['factor'], 'amount' => $l['amount'], 'at_list' => $l['price'] === $l['list']], $lines),
            Offers::at($at, $customer?->member() ?? false)->map(fn ($o) => ['id' => $o->id, 'kind' => $o->kind, 'rule' => $o->rule]));

        return array_map(fn ($l, $f) => ['offer' => min($l['offer'], $l['discount'], $f['off']), 'offer_id' => $f['offer_id']] + $l, $lines, $found);
    }

    /** @return array{full: int, given: int} how far the bill is below the shop's prices, offers left out */
    private function discountGiven(array $data, array $lines, array $bill): array
    {
        [$full, $given] = [0, $data['discount']];
        foreach ($lines as $n => $line) {
            $gross = $bill['lines'][$n]['gross'];
            $list = $line['list'] === null ? $gross : max($gross, Calc::lineTotal($line['qty'], $line['list'], $line['factor']) - ($line['amount'] !== null ? 100 : 0));
            $full += $list;
            $given += $list - $gross + $line['discount'] - $line['offer'];
        }

        return ['full' => $full, 'given' => $given];
    }

    private function checkDiscount(array $given, array $lines, User $seller, ?User $approver): void
    {
        if ($approver !== null) {
            return;
        }
        if (in_array(null, array_column($lines, 'list'), true)) {
            throw new DomainError('price_not_set', 'এই মালের দাম বসানো নেই। মালিক বা ম্যানেজারকে দাম বসাতে বলুন।', 'This item has no price yet. Ask the owner or manager to set it.');
        }
        // A cashier cannot send a bill in the name of the owner to get around the limit.
        $limit = $seller->allows('approve') ? Tenant::user()->discount_limit_bp : $seller->discount_limit_bp;
        if ($limit * $given['full'] < $given['given'] * 10000) {
            throw new DomainError('discount_limit', 'এত ছাড় দেওয়ার অনুমতি নেই। ম্যানেজারের অনুমোদন লাগবে।', 'This discount is over your limit. A manager must approve it.', 403);
        }
    }

    /**
     * The tax inside each line, at the rate that was printed on the receipt.
     *
     * @return list<array{bp: int, vat: int}>|null
     */
    private function vat(array $lines, array $bill): ?array
    {
        $shop = Tenant::shop();
        if (! $shop->setting('vat')) {
            return null;
        }

        return array_map(function ($line, $sums) use ($shop) {
            $bp = $line['vat_bp'] ?? $line['product']->vat_bp ?? (int) $shop->setting('vat_bp');

            return ['bp' => $bp, 'vat' => Calc::mulDiv($sums['net'], $bp, 10000 + $bp)];
        }, $lines, $bill['lines']);
    }

    private function tellOwner(Sale $sale, array $given, User $seller): void
    {
        $limit = (int) Tenant::shop()->setting('alert_discount_bp');
        if ($seller->role === 'owner' || $given['given'] <= 0 || $limit * $given['full'] >= $given['given'] * 10000) {
            return;
        }
        $percent = intdiv($given['given'] * 100, max(1, $given['full']));
        $this->notices->tell(Tenant::shop(), 'discount', Show::pair(fn (Show $s) => $s->t('বড় ছাড়: ', 'Large discount: ').$sale->memo_no),
            Show::pair(fn (Show $s) => $s->taka($given['given']).' ('.$s->digits($percent).'%), '.$seller->name), "bills/{$sale->id}");
    }

    /** A limit the owner has set for this customer. A manager may go over it. */
    private function checkCredit(array $payments, ?Customer $customer): void
    {
        $due = (int) collect($payments)->where('method', 'due')->sum('amount');
        if ($due === 0 || $customer?->credit_limit === null) {
            return;
        }
        if ($due + (int) DueEntry::query()->where('customer_id', $customer->id)->sum('amount') > $customer->credit_limit) {
            throw new DomainError('credit_limit', "{$customer->name}-এর বাকির সীমা পার হয়ে যাচ্ছে। ম্যানেজারের অনুমোদন লাগবে।", "This is over the credit limit of {$customer->name}. A manager must approve it.", 403);
        }
    }

    private function customer(?array $data): ?Customer
    {
        if ($data === null) {
            return null;
        }
        $known = Customer::query()->where('uuid', $data['uuid'])->first();
        if ($known === null && blank($data['name'] ?? null)) {
            throw new DomainError('customer_not_found', 'কাস্টমার পাওয়া যায়নি।', 'The customer was not found.');
        }

        return $known ?? Customer::create(['uuid' => $data['uuid'], 'name' => $data['name'], 'phone' => $data['phone'] ?? null]);
    }

    /** @return SaleReturn|null the return that pays for (part of) this bill */
    private function checkPayments(array $data, int $total, ?Customer $customer): ?SaleReturn
    {
        $payments = collect($data['payments']);
        if ((int) $payments->sum('amount') !== $total) {
            throw new DomainError('payment_differs', 'টাকার হিসাব বিলের সাথে মিলছে না।', 'The payments do not add up to the bill.');
        }
        if ($customer === null && $payments->contains('method', 'due')) {
            throw new DomainError('due_needs_customer', 'বাকি রাখতে কাস্টমারের নাম লাগবে।', 'A due needs a customer.');
        }
        $cod = $payments->contains('method', 'cod');
        if (($cod || isset($data['delivery'])) && ! Tenant::shop()->plan?->has('delivery')) {
            throw new DomainError('not_in_plan', 'এই সুবিধা আপনার প্যাকেজে নেই।', 'Your package does not include this.', 403);
        }
        if ($cod && ! isset($data['delivery'])) {
            throw new DomainError('cod_needs_delivery', 'ডেলিভারিতে টাকা নিতে হলে ঠিকানা লাগবে।', 'Cash on delivery needs an address.');
        }
        $exchange = $payments->where('method', 'exchange');
        if ($exchange->isEmpty()) {
            return null;
        }
        $return = $exchange->count() === 1 ? SaleReturn::query()->where('uuid', $exchange->first()['ref'] ?? '')->where('method', 'exchange')->whereNull('used_in_sale_id')->lockForUpdate()->first() : null;
        if ($return === null || $exchange->first()['amount'] !== min($return->amount, $total)) {
            throw new DomainError('exchange_invalid', 'বদলের টাকা আগেই ব্যবহার হয়েছে বা মিলছে না।', 'The exchange was used already or does not match.');
        }

        return $return;
    }

    private function pay(Sale $sale, array $payments, ?Customer $customer, ?SaleReturn $exchange, Carbon $at): void
    {
        $ref = ['ref_type' => 'sale', 'ref_id' => $sale->id];
        foreach ($payments as $p) {
            if ($p['amount'] === 0) {
                continue;
            }
            SalePayment::create(['sale_id' => $sale->id, 'method' => $p['method'], 'amount' => $p['amount'], 'tendered' => $p['tendered'] ?? null, 'ref' => $p['ref'] ?? null]);
            match ($p['method']) {
                'due' => DueEntry::create(['customer_id' => $customer->id, 'type' => 'sale', 'amount' => $p['amount'], 'user_id' => Tenant::user()->id, 'occurred_at' => $at] + $ref),
                'exchange', 'points', 'cod' => null,
                default => $this->cash->post($p['method'], 'sale', $p['amount'], $ref, $at),
            };
        }
        if ($exchange !== null) {
            $exchange->update(['used_in_sale_id' => $sale->id]);
            $left = $exchange->amount - min($exchange->amount, $sale->total);
            $left > 0 && $this->cash->post('cash', 'refund', -$left, ['ref_type' => 'sale_return', 'ref_id' => $exchange->id], $at);
        }
    }
}
