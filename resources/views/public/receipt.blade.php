@extends('public.layout')
@section('title', $shop->name.' · '.$sale->memo_no)
@section('style')
<style>
body{padding:24px 14px}.paper{max-width:430px;margin:0 auto;background:var(--surface);border:1px solid var(--line-strong);padding:24px 20px}.mid{text-align:center}.mid img{max-height:84px;max-width:70%}.mid h1{font-size:26px;line-height:1.25}
.pair{display:flex;justify-content:space-between;gap:12px}.meta{border-block:1px solid var(--ink);padding:8px 0;margin:14px 0 6px;font-size:16px}table{width:100%;border-collapse:collapse}td{padding:8px 0;border-bottom:1px dashed var(--line-strong);vertical-align:top}small{color:var(--ink-soft);font-size:15px}.all{font-size:30px;font-weight:750;margin:10px 0}.due{color:var(--danger);font-weight:700}.void{border:2px solid var(--danger);color:var(--danger);font-weight:700;padding:6px;margin:12px 0}
</style>
@endsection
@section('body')
<main class="paper"><div class="mid">@if($shop->logo)<img src="{{ asset('uploads/'.$shop->logo) }}" alt="">@endif<h1>{{ $shop->name }}</h1><p class="soft">{{ $shop->address }}@if($shop->address && $shop->phone)<br>@endif{{ $show->phone($shop->phone) }}</p>
@if($sale->status === 'void')<p class="void">{{ $show->t('এই বিল বাতিল হয়েছে', 'This bill was cancelled') }}</p>@endif</div>
<div class="meta"><div class="pair"><span>{{ $show->t('মেমো', 'Memo') }} {{ $sale->memo_no }}</span><span>{{ $show->when($sale->sold_at) }}</span></div></div>
<table>@foreach($sale->items as $i)<tr><td>{{ $show->t($i->name_bn, $i->name_en) }}<br><small>{{ $show->qty($i) }} × {{ $show->taka($i->unit_price) }}@if($i->discount), {{ $show->t('ছাড়', 'discount') }} {{ $show->taka($i->discount) }}@endif</small></td><td class="n">{{ $show->taka($i->total) }}</td></tr>@endforeach</table>
@if($sale->discount)<div class="pair" style="margin-top:8px"><span>{{ $show->t('ছাড়', 'Discount') }}</span><span>{{ $show->taka(-$sale->discount) }}</span></div>@endif
@if($sale->rounding)<div class="pair"><span>{{ $show->t('রাউন্ডিং', 'Rounding') }}</span><span>{{ $show->taka($sale->rounding) }}</span></div>@endif
<div class="pair all"><span>{{ $show->t('মোট', 'Total') }}</span><span>{{ $show->taka($sale->total) }}</span></div>
@foreach($sale->payments as $p)@if($p->amount)<div @class(['pair', 'due' => $p->method === 'due'])><span>{{ $show->t(...App\Support\Show::METHODS[$p->method]) }}</span><span>{{ $show->taka($p->amount) }}</span></div>@endif @endforeach
@if($back = (int) $sale->returns->sum('amount'))<div class="pair"><span>{{ $show->t('পরে মাল ফেরত', 'Returned later') }}</span><span>{{ $show->taka($back) }}</span></div>@endif
<p class="mid" style="margin-top:18px">{{ $shop->setting('receipt_footer') ?: $show->t('ধন্যবাদ, আবার আসবেন', 'Thank you, come again') }}</p></main>
@include("public.wants")
@endsection
