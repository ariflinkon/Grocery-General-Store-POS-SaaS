@extends('public.layout')
@section('title', $show->t($brand['title_bn'], $brand['title_en']))
@section('meta')<meta name="description" content="{{ $show->t('মুদি দোকান, জেনারেল স্টোর ও মিনি সুপারশপের বিক্রি, বাকি, স্টক ও ক্যাশের হিসাব। ইন্টারনেট না থাকলেও বিক্রি চলে।', 'Sales, dues, stock and cash for grocery and general stores in Bangladesh. Selling goes on without internet.') }}">@endsection
@section('style')
<style>
.w{max-width:1120px;margin:0 auto;padding:0 24px}
.top{display:flex;align-items:center;gap:20px;padding:16px 0}.top img{height:46px;max-width:240px;object-fit:contain}.top nav{margin-left:auto;display:flex;gap:18px;align-items:center}.top .btn{min-height:42px;white-space:nowrap}
.hero{background:var(--primary);color:var(--on-primary);border-bottom:8px solid var(--accent)}
.hero .w{display:grid;grid-template-columns:1.15fr 1fr;gap:56px;align-items:center;padding-top:56px;padding-bottom:60px}
.hero h1{font-size:clamp(34px,4.6vw,54px);line-height:1.18;font-weight:750;letter-spacing:-.01em}.hero p{font-size:20px;margin:18px 0 28px;max-width:34em}
.hero .btn.go{background:var(--accent);border-color:var(--accent);color:var(--on-accent);font-size:20px;min-height:56px}.hero small{display:block;margin-top:12px;font-size:16px;opacity:.85}
.calc{background:var(--surface);color:var(--ink);padding:24px 26px 22px;border-radius:var(--r)}.calc h2{font-size:21px}.calc label{display:grid;grid-template-columns:1fr 150px;align-items:center;gap:14px;padding:10px 0;border-bottom:1px dashed var(--line-strong)}
.calc input{width:100%;font:inherit;font-weight:650;font-size:22px;line-height:1.2;text-align:right;padding:9px 12px;border:1px solid var(--line-strong);border-radius:var(--r);color:inherit;background:var(--surface)}.calc output{display:block;text-align:right;font-size:44px;font-weight:750;line-height:1.2;margin-top:12px;color:var(--primary)}
.does{display:grid;grid-template-columns:280px 1fr;gap:0 48px;padding:64px 24px}.does h2{font-size:30px;line-height:1.25;grid-row:1/99}.does dl{margin:0}.does dl>div{display:grid;grid-template-columns:200px 1fr;gap:6px 28px;padding:18px 0;border-top:1px solid var(--line-strong)}.does dt{font-weight:700;font-size:20px;color:var(--primary)}.does dd{margin:0}
.book{background:var(--khata-paper);border-block:1px solid var(--line-strong)}.book .w{display:grid;grid-template-columns:1fr 1.25fr;gap:56px;padding-top:56px;padding-bottom:56px;align-items:center}.book h2{font-size:30px;line-height:1.25;margin-bottom:12px}
.leaf{border-top:2px solid var(--khata-margin)}.leaf div{display:grid;grid-template-columns:88px 1fr 90px 90px 100px;border-bottom:1px solid var(--khata-rule)}.leaf span{padding:8px 10px}.leaf span:first-child{border-right:2px solid var(--khata-margin);color:var(--ink-soft);font-size:16px}.leaf b{padding:8px 10px;text-align:right;font-weight:600}.leaf .last b:last-child{color:var(--danger);font-weight:750}
.price{padding:60px 24px}.price h2{font-size:30px;margin-bottom:18px}.price table{width:100%;border-collapse:collapse;background:var(--surface);border:1px solid var(--line-strong)}.price th,.price td{padding:13px 18px;border-bottom:1px solid var(--line);text-align:left}.price .n{text-align:right;font-weight:700;font-size:20px}.price th.n{font-size:16px}
footer{border-top:1px solid var(--line-strong);padding:24px 0;font-size:16px}
@media(max-width:820px){.hero .w,.book .w{grid-template-columns:minmax(0,1fr);gap:32px;padding-top:36px;padding-bottom:40px}.does{grid-template-columns:1fr;padding-block:44px}.does h2{grid-row:auto;margin-bottom:18px}.does dl>div{grid-template-columns:1fr}.top img{height:36px;max-width:150px}.top{gap:10px}.top nav{gap:10px;font-size:16px}.top .btn{padding:6px 14px}.leaf div{grid-template-columns:74px 1fr 66px 78px}.leaf span,.leaf b{padding:8px 6px;white-space:nowrap}.top img{max-width:120px}.leaf div>:nth-child(3){display:none}.price{overflow-x:auto}.price th,.price td{padding:11px 10px}}
</style>
@endsection
@section('body')
<div class="w"><header class="top"><img src="{{ $brand['logo_light'] }}" alt="{{ $show->t($brand['name_bn'], $brand['name_en']) }}"><nav><a href="?lang={{ $show->t('en', 'bn') }}">{{ $show->t('English', 'বাংলা') }}</a><a class="btn main" href="{{ asset('app/index.html') }}">{{ $show->t('দোকানে ঢুকুন', 'Sign in') }}</a></nav></header></div>
<section class="hero"><div class="w"><div>
<h1>{{ $show->t('বিক্রি, বাকি, স্টক আর ক্যাশ। এক দোকানের এক হিসাব।', 'Sales, dues, stock and cash. One set of books for your shop.') }}</h1>
<p>{{ $show->t('মুদি দোকান, জেনারেল স্টোর আর মিনি সুপারশপের জন্য। কম্পিউটারে চলে, ফোনেও চলে। ইন্টারনেট চলে গেলেও বিক্রি থামে না, লাইন এলে বিল নিজে থেকে জমা হয়।', 'For grocery shops, general stores and mini super shops, on a computer or a phone. Selling goes on when the internet is down, and the bills are saved when it is back.') }}</p>
<a class="btn go" href="{{ asset('app/index.html') }}{{ $trial > 0 ? '#/register' : '' }}">{{ $trial > 0 ? $show->t($show->digits($trial).' দিন ফ্রি চালিয়ে দেখুন', "Try it free for $trial days") : $show->t('দোকানে ঢুকুন', 'Sign in') }}</a></div>
<form class="calc" onsubmit="return false"><h2>{{ $show->t('“ভাই, ১০০ টাকার চাল দেন”', '“Rice for 100 taka, please”') }}</h2>
<label>{{ $show->t('চালের দর, কেজি', 'Price of a kilo') }}<input id="p" inputmode="decimal" value="{{ $show->digits(68) }}"></label><label>{{ $show->t('কত টাকার', 'For how much') }}<input id="a" inputmode="decimal" value="{{ $show->digits(100) }}"></label>
<output id="o" for="p a">{{ $show->digits('1.471') }} {{ $show->t('কেজি', 'kg') }}</output><p class="soft">{{ $show->t('টাকা বদলে দেখুন। বিল হবে ঠিক তত টাকার, আর স্টক থেকে কমবে ঠিক এই ওজন।', 'Change the amount and see. The bill is exactly that, and exactly this weight leaves the stock.') }}</p></form></div></section>
<section class="w does"><h2>{{ $show->t('সারাদিনের কাজ যেভাবে চলে', 'How the day goes') }}</h2><dl>
@foreach([
 ['বিক্রি', 'Selling', 'বারকোড স্ক্যান করুন, নাম বা শর্টকোড লিখুন, নয়তো ফোনের ক্যামেরা ধরুন। নগদ টাকা, বিকাশ, রকেট, কার্ড আর বাকি একই বিলে ভাগ করা যায়।', 'Scan, type a name or a short code, or use the camera of the phone. Split one bill between cash, bKash, Rocket, card and due.'],
 ['খোলা মাল', 'Loose goods', 'বস্তা, কার্টন আর ডজনে কিনে কেজি, পিস আর পাতায় বেচুন। রূপান্তর নিজে থেকেই হয়।', 'Buy by the sack, carton or dozen and sell by the kilo or piece. The conversion is done for you.'],
 ['রসিদ', 'Receipts', '৫৮ ও ৮০ মিমি প্রিন্টারে পরিষ্কার বাংলা, চাইলে A4 বা A5। রসিদ নিজের WhatsApp থেকেও পাঠাতে পারেন।', 'Clear Bangla on 58 and 80 mm printers, or on A4 and A5. Share it from your own WhatsApp too.'],
 ['মেয়াদ ও স্টক', 'Expiry and stock', 'যে মালের মেয়াদ আগে শেষ, সেটি আগে বিক্রির হিসাবে যায়। ৩০, ১৫ আর ৭ দিন আগে জানতে পারবেন।', 'What expires first is sold first in the books. You are warned 30, 15 and 7 days ahead.'],
 ['লাভ', 'Profit', 'প্রতিটি চালানের আসল কেনা দাম ধরে লাভ। ক্যাশিয়ার কেনা দাম বা লাভ দেখতে পান না।', 'Profit comes from the real cost of each batch. Cashiers never see cost or profit.'],
 ['ক্যাশ মেলানো', 'Closing the cash', 'রাতে নোট গুনে লিখুন। কত থাকার কথা আর কত কম বা বেশি, সাথে সাথে দেখাবে।', 'Count the notes at night and see at once what is short or over.'],
] as [$bn, $en, $textBn, $textEn])<div><dt>{{ $show->t($bn, $en) }}</dt><dd>{{ $show->t($textBn, $textEn) }}</dd></div>@endforeach
</dl></section>
<section class="book"><div class="w"><div><h2>{{ $show->t('বাকির খাতা, খাতার মতোই', 'A due book that looks like one') }}</h2><p>{{ $show->t('কে কবে কত নিলেন, কত দিলেন, কত রইল। এক চাপে নিজের WhatsApp থেকে ভদ্রভাবে তাগাদা দিন।', 'Who took how much, what was paid and what is left. Send a polite reminder from your own WhatsApp with one tap.') }}</p></div>
<div><div class="leaf" role="img" aria-label="{{ $show->t('খাতার একটি উদাহরণ পাতা', 'A sample page of the book') }}">
@foreach([[3, 'মেমো A1-0412', 'Memo A1-0412', 85000, 0, 85000], [9, 'মেমো A1-0447', 'Memo A1-0447', 32000, 0, 117000], [15, 'টাকা দিলেন', 'Paid', 0, 70000, 47000]] as $i => [$day, $bn, $en, $took, $paid, $left])
<div @class(['last' => $i === 2])><span>{{ $show->digits($day) }} {{ $show->t('পৌষ', 'Dec') }}</span><span>{{ $show->t($bn, $en) }}</span><b>{{ $took ? $show->taka($took) : '' }}</b><b>{{ $paid ? $show->taka($paid) : '' }}</b><b>{{ $show->taka($left) }}</b></div>@endforeach
</div><p class="soft" style="font-size:15px;margin-top:8px">{{ $show->t('উদাহরণ', 'Example') }}</p></div></div></section>
@if($plans->isNotEmpty())
<section class="w price"><h2>{{ $show->t('দাম', 'Prices') }}</h2><table><thead><tr><th>{{ $show->t('প্যাকেজ', 'Package') }}</th><th>{{ $show->t('কতজন, কত রকম মাল', 'People and items') }}</th><th class="n">{{ $show->t('মাসে', 'Monthly') }}</th>@if($plans->contains(fn ($p) => $p->price_half !== null))<th class="n">{{ $show->t('৬ মাসে', '6 months') }}</th>@endif @if($plans->contains(fn ($p) => $p->price_year !== null))<th class="n">{{ $show->t('বছরে', 'Yearly') }}</th>@endif</tr></thead><tbody>
@foreach($plans as $p)<tr><td><b>{{ $show->t($p->name_bn, $p->name_en) }}</b></td><td>{{ $p->limits['users'] ? $show->t($show->digits($p->limits['users']).' জন', $p->limits['users'].' people') : $show->t('যত জন খুশি', 'Any number') }}, {{ $p->limits['products'] ? $show->t($show->digits($p->limits['products']).' রকম', $p->limits['products'].' items') : $show->t('যত রকম খুশি', 'any number of items') }}</td><td class="n">{{ $show->taka($p->price_month) }}</td>@if($plans->contains(fn ($x) => $x->price_half !== null))<td class="n">{{ $p->price_half === null ? '—' : $show->taka($p->price_half) }}</td>@endif @if($plans->contains(fn ($x) => $x->price_year !== null))<td class="n">{{ $p->price_year === null ? '—' : $show->taka($p->price_year) }}</td>@endif</tr>@endforeach
</tbody></table>@if($buy)<p style="margin-top:20px"><a class="btn main" href="{{ $buy }}">{{ $show->t('প্যাকেজ কিনুন', 'Buy a package') }}</a></p>@endif</section>
@endif
<footer><div class="w soft">{{ $show->t($brand['name_bn'], $brand['name_en']) }} · <a href="{{ route('privacy') }}{{ $show->t('', '?lang=en') }}">{{ $show->t('গোপনীয়তা', 'Privacy') }}</a></div></footer>
<script>
(function(){var B='০১২৩৪৫৬৭৮৯',bn=@json($show->t('bn', 'en'))==='bn',p=document.getElementById('p'),a=document.getElementById('a'),o=document.getElementById('o');
function num(s){return parseFloat(s.replace(/[০-৯]/g,function(d){return B.indexOf(d)}).replace(/,/g,''))}
function run(){var x=num(p.value),y=num(a.value);if(!(x>0&&y>0)){o.textContent='—';return}var s=(Math.round(y*1000/x)/1000).toString();o.textContent=(bn?s.replace(/\d/g,function(d){return B[d]}):s)+(bn?' কেজি':' kg')}
p.addEventListener('input',run);a.addEventListener('input',run)})();
</script>
@endsection
