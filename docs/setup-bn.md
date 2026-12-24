# সেটআপ ও সার্ভারে তোলা (Hostinger)

লাগবে: PHP 8.3 বা নতুন (`pdo_mysql`, `mbstring`, `intl`, `gd`, `openssl`), MySQL, একটি ডোমেইন বা সাবডোমেইন, SSL। সার্ভারে Node লাগে না।

## ১. ফাইল বানানো

নিজের কম্পিউটারে (PHP, Composer, Node 22 থাকতে হবে):

```bash
bash scripts/build-release.sh      # release/mudi-pos.zip
```

## ২. সার্ভারে

1. hPanel থেকে সাবডোমেইন খুলুন, PHP 8.3 বাছুন, SSL চালু করুন।
2. নতুন MySQL ডাটাবেস ও ইউজার বানান। GeckoX-এর ডাটাবেস ব্যবহার করবেন না।
3. zip-এর সবকিছু সাবডোমেইনের ফোল্ডারে extract করুন। রুটের `.htaccess` শুধু `public/` খোলা রাখে।
4. `.env.example` কপি করে `.env` বানান। বদলান: `APP_URL`, `DB_*`, `MAIL_*`। `MAIL_MAILER=smtp` না দিলে কোনো ইমেইল যাবে না। `POS_SUPPORT_EMAIL` গোপনীয়তার পাতায় দেখায়।
5. SSH-এ ওই ফোল্ডারে:

```bash
php artisan key:generate
php artisan migrate --seed --force
php artisan pos:admin আপনার-ইমেইল
php artisan optimize
```

6. Cron Jobs-এ প্রতি মিনিটে: `php /home/USER/domains/DOMAIN/public_html/artisan schedule:run`

Cron না চললে দিনের হিসাব, ব্যাকআপ ও অটো মেসেজ হবে না। অ্যাডমিনের "সিস্টেম" পাতায় শেষ ব্যাকআপের সময় দেখা যায়।

`APP_KEY` হারালে encrypted key আর পড়া যাবে না, তাই `.env`-এর একটি কপি নিরাপদ জায়গায় রাখুন। `.env` GitHub-এ দেবেন না।

## ৩. প্রথমবার অ্যাডমিনে

`https://আপনার-ঠিকানা/app/admin.html`

- **ব্র্যান্ডিং:** নাম, লোগো ও রং।
- **প্যাকেজ:** দাম বসান। দাম না দিলে মূল্য পেজে প্যাকেজ দেখায় না।
- **চ্যানেল কন্ট্রোল:** WhatsApp শেয়ার বাটন চালু আছে, বাকিগুলো বন্ধ।
- **মেসেজের সার্ভিস:** WhatsApp Cloud API, SMS গেটওয়ে বা SMTP বসিয়ে টেস্ট পাঠান। টেস্ট সফল হলে চ্যানেল কন্ট্রোলে সুইচ আসে, তারপর প্যাকেজে টিক ও মাসিক কোটা দিন।
- **সিস্টেম:** AI key ও অ্যাপের push-এর Firebase service account এখানে বসে। দুটোই ঐচ্ছিক।

## ৪. geckox.net-এর সাথে যুক্ত করা

1. লম্বা একটি secret বানান: `openssl rand -hex 32`
2. এখানকার `.env`-এ `GECKOX_TOOL_SECRET`, আর geckox.net-এর `.env`-এ একই মান দিন।
3. geckox.net-এর `config/tools.php`-এ এই প্রোডাক্টের code ও ঠিকানা যোগ করুন (`docs/online-tools.md` দেখুন)।
4. `GECKOX_PRODUCT_CODE` যেন License Panel-এর code-এর সাথে মেলে।

## ৫. আপডেট

ডাটাবেসের ব্যাকআপ নিন, নতুন zip আগেরটার উপর extract করুন (`.env`, `storage` ও `public/uploads` থাকবে), তারপর:

```bash
php artisan migrate --force && php artisan optimize
```

## ৬. ব্যাকআপ

প্রতি রাতে (বাংলাদেশ সময় রাত ২:৩০) পুরো ডাটাবেস `storage/app/backups`-এ জমা হয়, শেষ ১৪টি থাকে। সপ্তাহে অন্তত একটি নিজের কম্পিউটারে নামিয়ে রাখুন, কারণ সার্ভার নষ্ট হলে সেখানকার কপিও যাবে।

```bash
php artisan pos:backup                 # এখনই একটি
php artisan pos:restore ফাইলের-নাম      # ফেরত আনা: এখনকার সব তথ্য মুছে ব্যাকআপের তথ্য বসে
```

ফেরত আনার সময় একই `APP_KEY` থাকতে হবে, নইলে রাখা API key নতুন করে বসাতে হবে।

## ৭. দোকানের যন্ত্র

- **থার্মাল প্রিন্টার:** রসিদ ছবি হিসেবে যায়, তাই বাংলা ভাঙে না। ব্রাউজারের প্রিন্ট সব জায়গায় চলে। সরাসরি USB বা serial প্রিন্ট ও ক্যাশ ড্রয়ার চলে কম্পিউটারের Chrome বা Edge-এ।
- **স্কেল:** serial স্কেল Chrome বা Edge-এ। ওজন-বারকোডের শুরুর সংখ্যা সেটিংসে মিলিয়ে নিন।
- **স্ক্যানার:** USB স্ক্যানার কিবোর্ডের মতো কাজ করে, আলাদা সেটআপ লাগে না।
