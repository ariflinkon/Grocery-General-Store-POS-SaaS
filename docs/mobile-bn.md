# মোবাইল অ্যাপ বানানো

একই `client/` থেকে Android ও iOS অ্যাপ হয়। অ্যাপের ভেতরে স্ক্রিনগুলো থাকে, হিসাব জমা হয় `POS_URL`-এর সার্ভারে। নাম, লোগো ও রং অ্যাডমিনে বদলালে অ্যাপের ভেতরে নিজে থেকেই বদলায়। হোম স্ক্রিনের আইকন ও নাম বদলাতে নতুন build লাগে।

অ্যাপের পরিচয় (app id): `com.mudistorepos.app`। প্রথমবার স্টোরে তোলার পর এটি আর বদলানো যায় না। বদলাতে চাইলে তার আগে `client/capacitor.config.ts`, `client/android/app/build.gradle`, `MainActivity`-র ফোল্ডার ও Xcode-এর Bundle Identifier বদলান।

## Android

লাগবে: Node 22, JDK 21, Android SDK (Android Studio বসালে সাথে আসে)।

```bash
cd client && npm ci
POS_URL=https://geckox.net/grocery npm run app -- android
cd android
./gradlew assembleRelease      # app/build/outputs/apk/release/app-release.apk (সরাসরি ফোনে)
./gradlew bundleRelease        # app/build/outputs/bundle/release/app-release.aab (Play Store)
```

**সই করার key।** প্রথমবার একটি বানান:

```bash
keytool -genkeypair -v -keystore upload.jks -alias upload -keyalg RSA -keysize 4096 -validity 10000
```

তারপর `client/android/keystore.properties`:

```
storeFile=/পুরো/পথ/upload.jks
storePassword=...
keyAlias=upload
keyPassword=...
```

এই দুটি ফাইল GitHub-এ যায় না। হারালে সরাসরি দেওয়া APK-র আপডেট আর বসবে না, তাই দুই জায়গায় কপি রাখুন। Play Store-এ Play App Signing চালু থাকলে নতুন upload key চাওয়া যায়।

প্রতি আপডেটে `client/android/app/build.gradle`-এ `versionCode` এক বাড়ান।

## Push notification (ঐচ্ছিক)

1. [Firebase](https://console.firebase.google.com)-এ একটি project খুলুন, Android ও iOS অ্যাপ যোগ করুন (দুটোরই id `com.mudistorepos.app`)।
2. `google-services.json` রাখুন `client/android/app/`-এ, `GoogleService-Info.plist` রাখুন `client/ios/App/App/`-এ।
3. iOS-এর জন্য Apple Developer থেকে APNs key বানিয়ে Firebase-এ দিন।
4. Firebase-এর service account JSON অ্যাডমিনের "সিস্টেম" পাতায় বসান।
5. নতুন করে `npm run app` ও build।

ফাইল না থাকলে অ্যাপে push-এর সুইচ দেখায় না, খবর অ্যাপের ভেতরে আসে।

## iOS

লাগবে: Mac, Xcode 26 বা নতুন, CocoaPods, Apple Developer account (বছরে ৯৯ ডলার)।

```bash
cd client && npm ci
POS_URL=https://geckox.net/grocery npm run app -- ios
cd ios/App && pod install && open App.xcworkspace
```

Xcode-এ:

1. App target, Signing & Capabilities: নিজের Team বাছুন।
2. Push চাইলে "Push Notifications" capability যোগ করুন।
3. একটি আসল iPhone বেছে Run দিন। ক্যামেরা ও Bluetooth সিমুলেটরে চলে না।
4. Product, Archive, তারপর Distribute App, App Store Connect।

iPhone শুধু Bluetooth LE প্রিন্টারে ছাপতে পারে। পুরোনো ধরনের (SPP) প্রিন্টার Android-এ চলে, iPhone-এ নয়।

## স্টোরে দেওয়ার আগে আসল ফোনে দেখুন

- কম দামি একটি Android ফোনে (২ GB RAM) লগইন, ৫০টি মাল, ২০টি বিল
- নেট বন্ধ করে ৫টি বিল, অ্যাপ বন্ধ করে খোলা, নেট চালু: ৫টিই জমা হলো কিনা
- নিজের প্রিন্টারে ৫৮ ও ৮০ মিমি রসিদ, বাংলা পরিষ্কার কিনা, ক্যাশ ড্রয়ার
- ক্যামেরায় বারকোড, কম আলোতেও
- WhatsApp-এ লেখা ও রসিদের ছবি
- PIN ও আঙুলের ছাপ
