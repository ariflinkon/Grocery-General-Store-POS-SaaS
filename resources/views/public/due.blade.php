@extends('public.layout')
@section('title', $shop->name.' · '.$customer->name)
@section('style')
<style>
body{padding:24px 14px}.paper{max-width:560px;margin:0 auto;background:var(--khata-paper);border:1px solid var(--line-strong)}.top{padding:22px 20px;text-align:center}.top img{max-height:76px;max-width:70%}.top h1{font-size:25px;line-height:1.25}
.pair{display:flex;justify-content:space-between;align-items:baseline;gap:12px}.now{border-block:1px solid var(--ink);padding:12px 20px}.now b{font-size:34px;font-weight:750}.owes{color:var(--danger)}
.m{padding:12px 20px 8px;font-size:17px}.m b{font-weight:700}.e{display:grid;grid-template-columns:74px 1fr auto;border-top:1px solid var(--khata-rule)}.e>*{padding:9px 10px}.e>:first-child{border-right:2px solid var(--khata-margin);color:var(--ink-soft);font-size:15px;white-space:nowrap}.e b{font-weight:650;white-space:nowrap}
.e small{display:block;color:var(--ink-soft);font-size:15px;line-height:1.45}.sum{border-top:2px solid var(--khata-margin);padding:10px 20px 16px}
</style>
@endsection
@section('body')
@php($names = ['opening' => ['আগের খাতার বাকি', 'From the old book'], 'sale' => ['মেমো', 'Memo'], 'sale_void' => ['বিল বাতিল', 'Bill cancelled'], 'return' => ['মাল ফেরত', 'Goods returned'], 'receive' => ['টাকা দিয়েছেন', 'Paid']])
@php($at = \Illuminate\Support\Carbon::createFromFormat('!Y-m', $month['month']))
<main class="paper"><div class="top">@if($shop->logo)<img src="{{ asset('uploads/'.$shop->logo) }}" alt="">@endif<h1>{{ $shop->name }}</h1><p class="soft">{{ $shop->address }}@if($shop->address && $shop->phone)<br>@endif{{ $show->phone($shop->phone) }}</p></div>
<div class="now pair"><span>{{ $customer->name }}<br><span class="soft">{{ $due > 0 ? $show->t('এখন বাকি', 'Due now') : $show->t('কোনো বাকি নেই', 'Nothing due') }}</span></span><b @class(['owes' => $due > 0])>{{ $show->taka($due) }}</b></div>
<div class="m pair"><a href="?month={{ $at->copy()->subMonth()->format('Y-m') }}">{{ $show->t('আগের মাস', 'Earlier') }}</a><b>{{ $show->month($month['month']) }}</b>@if($month['month'] < now('Asia/Dhaka')->format('Y-m'))<a href="?month={{ $at->copy()->addMonth()->format('Y-m') }}">{{ $show->t('পরের মাস', 'Later') }}</a>@else<span></span>@endif</div>
@if($month['opening'])<div class="e"><span></span><span>{{ $show->t('আগের জের', 'Brought forward') }}</span><b>{{ $show->taka($month['opening']) }}</b></div>@endif
@foreach($month['entries'] as $e)<div class="e"><span>{{ $show->day(\Illuminate\Support\Carbon::parse($e['at'])) }}</span><span>{{ $show->t(...($names[$e['type']] ?? [$e['type'], $e['type']])) }} {{ $e['memo_no'] }}@foreach($e['items'] as $i)<small>{{ $show->t($i['name_bn'], $i['name_en']) }} {{ $show->qty((object) $i) }}, {{ $show->taka($i['total']) }}</small>@endforeach</span><b>{{ $show->taka($e['amount']) }}</b></div>@endforeach
@if(! $month['entries'])<div class="m soft">{{ $show->t('এই মাসে কোনো লেনদেন নেই।', 'Nothing in this month.') }}</div>@endif
<div class="sum pair"><span>{{ $show->t('মাস শেষে', 'At the end of the month') }}</span><b>{{ $show->taka($month['closing']) }}</b></div></main>
@include("public.wants")
@endsection
