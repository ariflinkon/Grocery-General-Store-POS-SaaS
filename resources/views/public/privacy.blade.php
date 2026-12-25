@extends('public.layout')
@section('title', $show->t('গোপনীয়তা', 'Privacy').' · '.$show->t($brand['title_bn'], $brand['title_en']))
@section('style')
<style>main{max-width:720px;margin:0 auto;padding:28px 24px 64px}main img{height:42px;max-width:220px;object-fit:contain}h1{font-size:34px;margin:26px 0 8px}h2{font-size:21px;margin:28px 0 6px;color:var(--primary)}ul{margin:0;padding-left:1.2em}li{margin:4px 0}</style>
@endsection
@section('body')
<main><a href="{{ url('/') }}"><img src="{{ $brand['logo_light'] }}" alt="{{ $show->t($brand['name_bn'], $brand['name_en']) }}"></a>
<h1>{{ $show->t('গোপনীয়তা', 'Privacy') }}</h1><p class="soft">{{ $show->t('ওয়েবসাইট, Android ও iPhone অ্যাপ, সবগুলোর জন্য একই কথা।', 'The same holds for the website and the Android and iPhone apps.') }} <a href="?lang={{ $show->t('en', 'bn') }}">{{ $show->t('English', 'বাংলা') }}</a></p>
@foreach([
 ['কী কী রাখা হয়', 'What is kept', [
  ['দোকানের নাম, ঠিকানা, ফোন ও লোগো।', 'The name, address, phone and logo of the shop.'],
  ['মালিক ও কর্মচারীর নাম, মোবাইল নম্বর বা ইমেইল, আর পাসওয়ার্ডের এমন রূপ যা থেকে আসল পাসওয়ার্ড বের করা যায় না।', 'Name and mobile number or email of the owner and staff, and a hash of the password from which the password cannot be read.'],
  ['দোকানদার যা লেখেন: মাল, বিল, স্টক, ক্যাশ, কাস্টমার ও সাপ্লায়ারের নাম, ফোন ও বাকি, চালানের ছবি।', 'What the shop writes: goods, bills, stock, cash, names, phones and dues of customers and suppliers, pictures of supplier bills.'],
  ['কে কখন কোন ডিভাইস থেকে কী বদলেছেন তার তালিকা।', 'A list of who changed what, when and on which device.']]],
 ['কেন', 'Why', [['দোকানের হিসাব চালাতে, রসিদ দিতে ও মালিককে তার হিসাব দেখাতে। বিজ্ঞাপনের জন্য নয়। তথ্য বিক্রি করা হয় না, আর অ্যাপে কোনো বিজ্ঞাপন বা নজরদারির কোড নেই।', 'To run the books of the shop, give receipts and show owners their figures. Not for advertising. Data is not sold, and the app holds no adverts and no tracking code.']]],
 ['কে দেখতে পান', 'Who can see it', [
  ['শুধু ওই দোকানের লোকজন, মালিকের দেওয়া অনুমতি অনুযায়ী। এক দোকান আরেক দোকানের কিছু দেখে না।', 'Only the people of that shop, as far as the owner allows. No shop sees another shop.'],
  ['রসিদ বা বাকির লিংক যার কাছে আছে, তিনি শুধু ওই রসিদ বা ওই বাকি দেখেন। দোকানদার লিংক বন্ধ করতে পারেন।', 'Whoever holds the link of a receipt or a due book sees that receipt or book only. The shop can switch a link off.'],
  ['WhatsApp-এ শেয়ার চাপলে লেখাটি দোকানদারের নিজের WhatsApp-এ খোলে। পাঠানো বা না পাঠানো তার ইচ্ছা।', 'The share button opens the text in the WhatsApp of the shopkeeper, who decides whether to send it.'],
  ['ফোনে খবর (push) চালু করলে তা Google, Apple বা ব্রাউজারের নির্মাতার সার্ভার হয়ে আসে।', 'Notifications, once allowed, travel through the servers of Google, Apple or the maker of the browser.'],
  ...($ai ? [['প্রশ্ন বলা বা চালান পড়ার সুবিধা ব্যবহার করলে প্রশ্নটি, তার দরকারি যোগফল বা চালানের ছবি Anthropic-এর কাছে যায়, সেখানে ৩০ দিন পর্যন্ত থাকতে পারে।', 'When you ask a question or have a supplier bill read, the question, the totals it needs or the picture goes to Anthropic, where it may be kept for up to 30 days.']] : [])]],
 ['ফোনের অনুমতি', 'Permissions on the phone', [
  ['ক্যামেরা: বারকোড পড়তে ও চালানের ছবি তুলতে। বারকোড পড়া হয় ফোনের ভেতরেই।', 'Camera: to read barcodes and photograph supplier bills. Barcodes are read on the phone itself.'],
  ['Bluetooth: রসিদ প্রিন্টারের জন্য। Android ১১ বা আগের ফোনে এর জন্য লোকেশনের অনুমতি চায়, কিন্তু লোকেশন নেওয়া বা রাখা হয় না।', 'Bluetooth: for the receipt printer. Up to Android 11 the phone asks for location for this, but no location is read or kept.'],
  ['আঙুলের ছাপ বা মুখ: যাচাই করে ফোন নিজে। ছাপ আমাদের কাছে আসে না। PIN-ও শুধু ওই ফোনে থাকে।', 'Fingerprint or face: checked by the phone. We never receive it. The PIN stays on that phone too.']]],
 ['কোথায়, কতদিন', 'Where and how long', [
  ['সার্ভারে, encrypted সংযোগে যায়। নেট ছাড়া বিক্রির জন্য মাল ও না-পাঠানো বিলের একটি কপি ফোন বা ব্রাউজারে থাকে। প্রতি রাতের ব্যাকআপ ১৪ দিন রাখা হয়।', 'On our server, sent over an encrypted connection. For selling offline a copy of the goods and the unsent bills stays on the device. Nightly backups are kept for 14 days.'],
  ['দোকান চালু থাকা পর্যন্ত। দোকান বন্ধ করে সব মুছতে চাইলে মালিক লিখে জানাবেন, ৩০ দিনের মধ্যে মোছা হবে।', 'For as long as the shop is in use. An owner who wants the shop and its data removed can write to us, and it is removed within 30 days.'],
  ['দোকানের কাস্টমার নিজের তথ্য দেখতে, ঠিক করতে বা মুছতে চাইলে আগে দোকানদারকে বলবেন।', 'Customers of a shop who want to see, correct or remove their data ask that shop first.']]],
] as [$bn, $en, $points])
<h2>{{ $show->t($bn, $en) }}</h2><ul>@foreach($points as [$pBn, $pEn])<li>{{ $show->t($pBn, $pEn) }}</li>@endforeach</ul>
@endforeach
@if($contact)<h2>{{ $show->t('যোগাযোগ', 'Contact') }}</h2><p><a href="mailto:{{ $contact }}">{{ $contact }}</a></p>@endif
</main>
@endsection
