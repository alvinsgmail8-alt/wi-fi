# Kiyim — Android va iOS ilova

Bu papka "Ertaga nima kiyaman" saytining mobil ilova qobig'i ([Capacitor](https://capacitorjs.com) 9).
Ilova https://kiyim-production.up.railway.app saytini ochadi, shuning uchun saytga kiritilgan har bir
yangilanish ilovada ham darhol ko'rinadi — ilovani qayta yig'ish shart emas.

## Android

APK'ni GitHub Actions o'zi yig'adi (`.github/workflows/kiyim-android.yml`): `kiyim/mobile/` o'zgarganda
yoki Actions → **Kiyim Android APK** → *Run workflow* bosilganda.
Tayyor fayl: GitHub → **Releases → kiyim-android → kiyim.apk**.

Telefonga o'rnatish: `kiyim.apk` ni yuklab oling → oching → "Noma'lum manbalardan o'rnatishga ruxsat" bering.

**Doimiy imzo.** Repo Secrets'ga `ANDROID_KEYSTORE_B64` va `ANDROID_KEYSTORE_PASSWORD` qo'shilsa,
APK doim bir xil kalit bilan imzolanadi va yangi versiya eskisining ustiga o'rnatiladi.
Ular bo'lmasa, har safar vaqtinchalik (debug) kalit ishlatiladi — yangilashdan oldin eskisini o'chirish kerak.

**Google Play.** Play Console hisobi (bir martalik $25) kerak; `./gradlew bundleRelease` bilan `.aab` yig'iladi.

## iOS

iOS ilovani faqat Mac kompyuterda Xcode bilan yig'ish mumkin:

```bash
cd kiyim/mobile && npm ci && npx cap sync ios && npx cap open ios
```

App Store uchun Apple Developer Program a'zoligi ($99/yil) kerak. Apple faqat saytni ochadigan
ilovalarni rad etishi mumkin (4.2-qoida), shuning uchun App Store'dan oldin iPhone'da PWA ishlatish qulay:
Safari → «Ulashish» → «Bosh ekranga qo'shish».

## Mahalliy ishlash

Node.js 24+ kerak (`npx cap ...`). Android Studio: `npm run android`, Xcode: `npm run ios`.
