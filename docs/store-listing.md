# স্টোরে দেওয়ার লেখা

স্ক্রিনশট: `client/store/` (1080 × 1920, দুই স্টোরের মাপ আলাদা হলে iPhone থেকে আবার নিন)। আইকন: `client/store/icon-512.png`।

## Google Play

**নাম (৩০ অক্ষরের মধ্যে):** মুদি POS: বিক্রি ও বাকির খাতা

**ছোট বর্ণনা (৮০):** দোকানের বিক্রি, বাকি, স্টক ও ক্যাশের হিসাব। ইন্টারনেট ছাড়াও বিক্রি চলে।

**পুরো বর্ণনা:**

মুদি দোকান, জেনারেল স্টোর ও মিনি সুপারশপের জন্য বিক্রি আর হিসাবের অ্যাপ।

বিক্রি
• নাম, শর্টকোড বা ক্যামেরায় বারকোড দিয়ে মাল খুঁজুন
• “১০০ টাকার চাল” লিখলে ওজন নিজে থেকে বেরোয়
• নগদ, বিকাশ, নগদ অ্যাপ, রকেট, কার্ড ও বাকি একই বিলে
• নেট না থাকলেও বিক্রি চলে, লাইন এলে বিল জমা হয়

রসিদ
• Bluetooth থার্মাল প্রিন্টারে পরিষ্কার বাংলা, ৫৮ ও ৮০ মিমি
• রসিদের ছবি বা লিংক নিজের WhatsApp থেকে

বাকির খাতা
• কে কত নিলেন, কত দিলেন, কত রইল
• আজ কাকে তাগাদা দেবেন তার তালিকা

স্টক
• বস্তা, কার্টন, ডজনে কিনে কেজি ও পিসে বিক্রি
• মেয়াদ শেষের ৩০, ১৫ ও ৭ দিন আগে জানা যায়

মালিকের জন্য
• আজকের বিক্রি, লাভ, বাকি ও ক্যাশের গরমিল
• ক্যাশিয়ার কেনা দাম বা লাভ দেখতে পান না
• PIN বা আঙুলের ছাপে অ্যাপ লক

অ্যাপে ঢুকতে দোকানের একটি অ্যাকাউন্ট লাগে।

**English title:** Mudi POS: Shop Sales & Dues

**Short description:** Sales, dues, stock and cash for grocery shops. Selling works offline too.

**Full description:**

A sales and bookkeeping app for grocery shops, general stores and mini super shops in Bangladesh.

• Find goods by name, short code or the camera
• Type "rice for 100 taka" and get the weight
• Split a bill between cash, bKash, Nagad, Rocket, card and due
• Sell without internet; bills are sent when it is back
• Clear Bangla receipts on 58 and 80 mm Bluetooth printers
• Share a receipt from your own WhatsApp
• A due book with a list of whom to remind today
• Buy by the sack or carton, sell by the kilo or piece, with expiry warnings
• Owners see sales, profit, dues and cash differences; cashiers never see cost or profit
• Lock the app with a PIN or fingerprint

An account of a shop is needed to sign in.

**Category:** Business. **Ads:** নেই। **Target age:** ১৮+।
**Privacy policy:** `https://আপনার-ঠিকানা/privacy` (আগে `.env`-এ `POS_SUPPORT_EMAIL` দিন)

### Data safety ফর্মের উত্তর

| প্রশ্ন | উত্তর |
| --- | --- |
| তথ্য নেওয়া হয়? | হ্যাঁ |
| পাঠানোর সময় encrypted? | হ্যাঁ (HTTPS) |
| মোছার অনুরোধ করা যায়? | হ্যাঁ, গোপনীয়তার পাতার ইমেইলে। সার্ভারে `php artisan pos:remove-shop` |
| নাম, ইমেইল, ফোন | নেওয়া হয়, অ্যাপ চালাতে ও অ্যাকাউন্টের জন্য |
| ঠিকানা | দোকান বা কাস্টমারের ঠিকানা লিখলে, অ্যাপ চালাতে |
| কেনাবেচার তথ্য | দোকানের বিল, অ্যাপ চালাতে |
| ছবি | লোগো ও চালানের ছবি, শুধু নিজে দিলে |
| লোকেশন | না। Android ১১ পর্যন্ত Bluetooth খুঁজতে অনুমতি চায়, কিন্তু পড়া হয় না |
| Device ID | push চালু করলে তার ঠিকানা |
| তৃতীয় পক্ষকে দেওয়া বা বিজ্ঞাপন | না |

## App Store

**Name (30):** মুদি POS
**Subtitle (30):** বিক্রি, বাকি ও স্টকের হিসাব
**Keywords (100):** মুদি,দোকান,বাকি,খাতা,হিসাব,বিক্রি,স্টক,রসিদ,POS,grocery,shop,due,receipt
**Description:** উপরেরটিই।

**App Review-এর জন্য নোট:** একটি ডেমো অ্যাকাউন্ট (মালিক) দিন। লিখে দিন: "The app is a companion for shops that already have an account. Nothing is sold inside the app, and it does not link to a purchase page. Bluetooth is used only for receipt printers."

দুই স্টোরের নিয়মে অ্যাপে প্যাকেজ কেনার বাটন, দাম বা কেনার লিংক নেই। এটি এভাবেই রাখুন।
