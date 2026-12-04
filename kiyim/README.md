# 👕 Ertaga nima kiyaman?

Ertangi ob-havoga qarab, **o'zingizdagi kiyimlardan** libos tanlab beradigan veb-dastur.

## Qanday ishlaydi
1. **Garderob** bo'limida kiyimlaringiz rasmini yuklaysiz (bir nechtasini birdan).
   Dastur rasmdan asosiy rangni avtomatik aniqlaydi, fayl nomidan turini taxmin qiladi
   (`jeans.jpg` → shim, `boots.jpg` → poyabzal). Har bir kiyimni bosib turi, issiqligi (1–5),
   uslubi va suv o'tkazmasligini to'g'rilang.
2. Ob-havo faqat **Toshkent** uchun olinadi — hech narsa sozlash shart emas.
3. **Ertangi libos** bo'limi ertangi prognozni oladi va:
   - ertalabki, kunduzgi va "sezilish" haroratidan, shamoldan samarali haroratni hisoblaydi;
   - har bir qavat (ust, past, kurtka, poyabzal, bosh kiyim, sharf) uchun kerakli issiqlikni aniqlaydi;
   - yomg'ir/qorda suv o'tkazmaydigan kurtka va poyabzalni afzal ko'radi;
   - ranglarni uyg'unlashtiradi (neytral ranglar + ko'pi bilan bitta yorqin aksent);
   - yaqinda kiyilgan narsalarni navbatga suradi ("✅ Shuni kiyaman" bosilganda belgilanadi);
   - tadbir turiga (kundalik / rasmiy / sport) mos uslubni tanlaydi.
   "🔄 Boshqa variant" — yangi kombinatsiya.

## Ro'yxatdan o'tish va saqlash
Dastur endi server bilan ishlaydi: foydalanuvchi bir marta **login va parol** bilan ro'yxatdan o'tadi,
garderobi va sozlamalari serverdagi bazada (SQLite) saqlanadi. Istalgan qurilmadan shu login bilan kirsa,
kiyimlari joyida turadi. Parollar `scrypt` bilan xeshlanadi, kirish 1 yil eslab qolinadi.

## Telefonda ishlatish
- **Ilova sifatida (PWA):** saytni telefonda oching. Android'da «O'rnatish» tugmasi chiqadi,
  iPhone'da Safari → «Ulashish» → «Bosh ekranga qo'shish».
- **Android APK:** GitHub → Releases → `kiyim-android` → `kiyim.apk` (batafsil: [`mobile/README.md`](mobile/README.md)).
- **iOS (Xcode):** [`mobile/README.md`](mobile/README.md).

## Ob-havo manbalari
Prognoz navbat bilan olinadi — biri ishlamasa, keyingisiga o'tadi:
1. **OpenWeatherMap** — serverda `OWM_KEY` o'zgaruvchisi berilgan bo'lsa (kalit brauzerga chiqmaydi).
2. **Open-Meteo** — kalitsiz.
3. **MET Norway (yr.no)** — kalitsiz zaxira.

## Ishga tushirish
Node.js 22.13+ kerak, boshqa kutubxona o'rnatilmaydi.

```bash
cd kiyim
OWM_KEY=<kalitingiz> npm start
```

So'ng brauzerda `http://localhost:3000` ni oching.

| O'zgaruvchi | Ma'nosi |
|---|---|
| `PORT` | server porti (standart 3000) |
| `DATA_DIR` | baza saqlanadigan papka (standart `kiyim/data`); serverda doimiy diskka (volume) ulang |
| `OWM_KEY` | OpenWeatherMap API kaliti (ixtiyoriy) |
