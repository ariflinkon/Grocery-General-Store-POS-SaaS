# সেটআপ ও সার্ভারে তোলা

POS চলছে **https://geckox.net/grocery** ঠিকানায়, geckox.net-এর অন্য প্রোডাক্টগুলোর মতোই: আলাদা সাবডোমেইন নেই, নিজের আলাদা ডাটাবেস আছে।

| কী | কোথায় |
|---|---|
| অ্যাপ (GitHub-এর কপি) | `~/domains/geckox.net/grocery-app` |
| ওয়েব ফোল্ডার | `~/domains/geckox.net/public_html/grocery` |
| সেটিংস ও ডাটাবেসের পাসওয়ার্ড | `grocery-app/.env` |
| প্রথম অ্যাডমিন ও ডেমো পাসওয়ার্ড | `grocery-app/storage/app/first-login.txt` (অ্যাডমিন পাসওয়ার্ড বদলানোর পর মুছে দিন) |

## ১. আপডেট

GitHub-এ নতুন কোড এলে hPanel-এর Terminal বা SSH-এ:

```bash
cd ~/domains/geckox.net/grocery-app
git pull --ff-only
nohup sh -c 'sh deploy/install.sh; echo "exit: $?"' > ~/grocery-install.log 2>&1 &
tail -f ~/grocery-install.log
```

শেষে `exit: 0` এলে কাজ শেষ। এই স্ক্রিপ্ট শুধু `grocery-app` আর `public_html/grocery`-তে লেখে, geckox.net-এর আর কিছুতে হাত দেয় না।

## ২. একদম নতুন করে বসাতে হলে

লাগবে: PHP 8.3 বা নতুন (`pdo_mysql`, `mbstring`, `intl`, `gd`, `openssl`), MySQL, Node 22 বা নতুন।

1. hPanel-এ নতুন MySQL ডাটাবেস ও ইউজার বানান। GeckoX-এর ডাটাবেস ব্যবহার করবেন না।
2. `cd ~/domains/geckox.net && git clone https://github.com/ariflinkon/Grocery-General-Store-POS-SaaS grocery-app`
3. `.env.example` কপি করে `.env` বানান। বদলান: `APP_URL=https://geckox.net/grocery`, `SESSION_PATH=/grocery`, `DB_*`, `MAIL_*`, `POS_SUPPORT_EMAIL` (গোপনীয়তার পাতায় দেখায়)। `MAIL_MAILER=smtp` না দিলে কোনো ইমেইল যাবে না। `POS_OPEN_REGISTRATION=false` দিলে দোকান খোলে শুধু GeckoX অ্যাকাউন্ট দিয়ে।
4. `composer install --no-dev`, `php artisan key:generate`, তারপর ১ নম্বরের `install.sh`।
5. `php artisan pos:admin আপনার-ইমেইল`, আর ডেমো দোকান চাইলে `php artisan pos:demo`।
6. Cron Jobs-এ প্রতি মিনিটে: `/opt/alt/php84/usr/bin/php /home/USER/domains/geckox.net/grocery-app/artisan schedule:run`

Cron না চললে দিনের হিসাব, ব্যাকআপ ও অটো মেসেজ হবে না। অ্যাডমিনের "সিস্টেম" পাতায় শেষ ব্যাকআপের সময় দেখা যায়।

`APP_KEY` হারালে encrypted key আর পড়া যাবে না, তাই `.env`-এর একটি কপি নিরাপদ জায়গায় রাখুন। `.env` GitHub-এ দেবেন না।

অন্য হোস্টিংয়ে নিজের ডোমেইনে বসাতে চাইলে `bash scripts/build-release.sh` একটি zip বানায় (`release/mudi-pos.zip`), সেটি extract করে ৩ থেকে ৬ নম্বর ধাপ করুন; `install.sh`-এর বদলে `php artisan migrate --seed --force && php artisan optimize`।

## ৩. প্রথমবার অ্যাডমিনে

`https://geckox.net/grocery/app/admin.html`

- **সিস্টেম > আপনার পাসওয়ার্ড:** প্রথমেই নিজের পাসওয়ার্ড দিন।
- **ব্র্যান্ডিং:** নাম, লোগো ও রং।
- **প্যাকেজ:** দাম বসান। দাম না দিলে মূল্য পেজে প্যাকেজ দেখায় না।
- **চ্যানেল কন্ট্রোল:** WhatsApp শেয়ার বাটন চালু আছে, বাকিগুলো বন্ধ।
- **মেসেজের সার্ভিস:** WhatsApp Cloud API, SMS গেটওয়ে বা SMTP বসিয়ে টেস্ট পাঠান। টেস্ট সফল হলে চ্যানেল কন্ট্রোলে সুইচ আসে, তারপর প্যাকেজে টিক ও মাসিক কোটা দিন।
- **সিস্টেম:** AI key ও অ্যাপের push-এর Firebase service account এখানে বসে। দুটোই ঐচ্ছিক।

## ৪. geckox.net থেকে বিক্রি

প্রোডাক্টের কোড `geckox-mudi`। লাইসেন্স প্যানেল ও geckox.net-এ একবার যা করতে হয়:

1. লাইসেন্স প্যানেলের PR merge করে Database Updates চালান, তারপর geckox.net-এর PR merge করে `php artisan migrate --force`।
2. লম্বা একটি secret বানান: `openssl rand -hex 32`। একই মান দিন এখানকার `.env`-এ `GECKOX_TOOL_SECRET` আর geckox.net-এর `.env`-এ `MUDI_TOOL_SECRET` নামে। দুই জায়গাতেই `php artisan config:cache`।
3. geckox.net-এর Admin > Catalog > Products-এ দাম দেখে প্রোডাক্টটি চালু করুন। চালু না করা পর্যন্ত কেউ পাতাটি দেখে না।

দোকানের কোনো মেসেজ geckox.net-এর নম্বর বা SIM দিয়ে যায় না: দুই পাশেই আটকানো আছে।

## ৫. ব্যাকআপ

প্রতি রাতে (বাংলাদেশ সময় রাত ২:৩০) পুরো ডাটাবেস `storage/app/backups`-এ জমা হয়, শেষ ১৪টি থাকে। সপ্তাহে অন্তত একটি নিজের কম্পিউটারে নামিয়ে রাখুন, কারণ সার্ভার নষ্ট হলে সেখানকার কপিও যাবে।

```bash
php artisan pos:backup                 # এখনই একটি
php artisan pos:restore ফাইলের-নাম      # ফেরত আনা: এখনকার সব তথ্য মুছে ব্যাকআপের তথ্য বসে
```

ফেরত আনার সময় একই `APP_KEY` থাকতে হবে, নইলে রাখা API key নতুন করে বসাতে হবে।

## ৬. দোকানের যন্ত্র

- **থার্মাল প্রিন্টার:** রসিদ ছবি হিসেবে যায়, তাই বাংলা ভাঙে না। ব্রাউজারের প্রিন্ট সব জায়গায় চলে। সরাসরি USB বা serial প্রিন্ট ও ক্যাশ ড্রয়ার চলে কম্পিউটারের Chrome বা Edge-এ।
- **স্কেল:** serial স্কেল Chrome বা Edge-এ। ওজন-বারকোডের শুরুর সংখ্যা সেটিংসে মিলিয়ে নিন।
- **স্ক্যানার:** USB স্ক্যানার কিবোর্ডের মতো কাজ করে, আলাদা সেটআপ লাগে না।
