# ⚡ AI Content Factory

Kichik bizneslar (kiyim, telefon do'konlari va boshqalar) uchun: **mahsulot rasmini yuklang — AI tayyor reklama yozadi.**

Bitta "post" = quyidagilarning hammasi, **o'zbekcha (lotin) va ruscha**:

- 📸 Instagram post matni (+ hashteglar)
- 📰 Reklama sarlavhasi (+ 2 ta muqobil)
- ✈️ Telegram kanal uchun tavsif
- 🎬 15–30 soniyalik Reels/Stories video ssenariysi (sahna, kadr, ekrandagi yozuv, ovoz)

AI: **Google Gemini bepul tarifi** (`gemini-2.5-flash`, band bo'lsa avtomatik `gemini-2.5-flash-lite`).

## Ishga tushirish

1. Bepul Gemini kalitini oling: https://aistudio.google.com/apikey
2. Sozlang:
   ```bash
   cd ai-content-factory
   npm install
   cp .env.example .env    # GEMINI_API_KEY va ADMIN_KEY ni yozing
   npm start
   ```
3. Brauzerda: http://localhost:3000  — admin panel: http://localhost:3000/admin.html

Kalitsiz sinab ko'rish: `.env` da `DEMO_MODE=1`.

## Tariflar (`lib/plans.js`)

| Xizmat | Narx |
|---|---|
| 10 ta post | 59 000 so'm |
| 30 ta post | 159 000 so'm |
| Oylik professional paket (30 kun, 300 tagacha) | 349 000 so'm |

Ro'yxatdan o'tganda `FREE_POSTS` (standart 3) ta post bepul.

## To'lov jarayoni (hozircha qo'lda)

1. Mijoz tarifni tanlaydi → buyurtma raqami (`B...`) va karta raqami chiqadi (`PAYMENT_*` sozlamalari).
2. Mijoz kartaga o'tkazib, chekni Telegram orqali yuboradi.
3. Siz `admin.html` da `ADMIN_KEY` bilan kirib, **"To'landi ✓"** ni bosasiz — postlar hisobga tushadi.

Keyingi bosqich: Click / Payme API orqali avtomatik to'lov.

## Tuzilishi

```
server.js          Express API: ro'yxat/kirish, generatsiya, buyurtmalar, admin
lib/gemini.js      Gemini REST (rasm + matn → JSON), qayta urinish va zaxira model
lib/prompt.js      Ko'rsatma: kiyim / telefon / boshqa toifalar, ohanglar, JSON sxema
lib/db.js          JSON-fayl baza (data/db.json) — o'sganda PostgreSQL ga o'tkazing
lib/plans.js       Tariflar
public/            Sayt (index.html, app.js, style.css) va admin.html
```

## Muhim eslatmalar

- **Bepul Gemini limiti**: daqiqasiga va kuniga so'rovlar soni cheklangan (aniq raqamlar Google AI Studio'da ko'rsatiladi).
  Limit tugasa foydalanuvchiga "band" xabari chiqadi va post **yechilmaydi**. Mijozlar ko'payganda pullik tarifga o'ting.
- Bepul tarifda Google so'rovlarni modelni yaxshilash uchun ishlatishi mumkin — mijozlarning maxfiy ma'lumotlarini yubormang.
- Muvaffaqiyatsiz generatsiyada post avtomatik qaytariladi; har foydalanuvchiga daqiqasiga 5 ta so'rov limiti bor.
- Rasm brauzerda 1280px gacha kichraytiriladi (tezroq va limitni tejaydi).
