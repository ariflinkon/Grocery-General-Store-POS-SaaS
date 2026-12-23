<?php

namespace App\Http\Controllers\Shop;

use App\Domain\DomainError;
use App\Domain\Reports;
use App\Http\Controllers\Controller;
use App\Models\Sale;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

class ReportController extends Controller
{
    public function days(Request $request, Reports $reports)
    {
        [$from, $to, $branch] = $this->asked($request, 92);

        return ['days' => $reports->profit($from, $to, 'day', $branch)];
    }

    public function months(Request $request, Reports $reports)
    {
        [$from, $to, $branch] = $this->asked($request, 1100);

        return ['months' => $reports->profit($from, $to, 'month', $branch)];
    }

    public function products(Request $request, Reports $reports)
    {
        [$from, $to, $branch] = $this->asked($request, 1100);

        return ['products' => $reports->products($from, $to, $branch)];
    }

    public function sellers(Request $request, Reports $reports)
    {
        [$from, $to, $branch] = $this->asked($request, 1100);

        return ['sellers' => $reports->sellers($from, $to, $branch)];
    }

    /** The tax by rate, and the bills behind it for the sales book. */
    public function vat(Request $request, Reports $reports)
    {
        [$from, $to] = $this->asked($request, 92);

        return ['rates' => $reports->vat($from, $to), 'bills' => Sale::query()->with('customer')->where('status', 'active')->whereNotNull('vat')->whereBetween('sold_at', [$from->copy()->utc(), $to->copy()->endOfDay()->utc()])->orderBy('sold_at')->limit(5000)->get()
            ->map(fn (Sale $s) => ['memo_no' => $s->memo_no, 'sold_at' => $s->sold_at->toIso8601String(), 'customer' => $s->customer?->name, 'buyer_bin' => $s->buyer_bin, 'total' => $s->total, 'vat' => $s->vat])];
    }

    /** @return array{0: Carbon, 1: Carbon, 2: ?int} */
    private function asked(Request $request, int $most): array
    {
        $data = $request->validate(['from' => 'required|date_format:Y-m-d', 'to' => 'required|date_format:Y-m-d|after_or_equal:from', 'branch' => 'nullable|integer']);
        [$from, $to] = [Carbon::parse($data['from'], 'Asia/Dhaka'), Carbon::parse($data['to'], 'Asia/Dhaka')];
        if ($from->diffInDays($to) > $most) {
            throw new DomainError('range_too_long', $most < 100 ? 'একবারে সর্বোচ্চ ৩ মাস দেখা যায়।' : 'একবারে সর্বোচ্চ ৩ বছর দেখা যায়।', 'That is too long a time at once.');
        }

        return [$from, $to, isset($data['branch']) ? (int) $data['branch'] : null];
    }
}
