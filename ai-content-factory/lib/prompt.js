// Gemini uchun ko'rsatma va javob sxemasi.

const CATEGORY_HINTS = {
  kiyim: `Mahsulot — kiyim. Rasmdan aniqlang: turi (ko'ylak, futbolka, kurtka...), rangi, mato taxminan,
uslubi (klassik, sport, kundalik), qaysi mavsum va qaysi holatlar uchun mosligi.
O'lchamlar (S–XXL) haqida so'rashni taklif qiling. Ayollar/erkaklar/bolalar uchunligini aniqlang.`,
  telefon: `Mahsulot — telefon yoki aksessuar. Rasmdan modelni, rangni va holatini (yangi / ishlatilgan) aniqlashga harakat qiling.
Agar model aniq bo'lmasa, umumiy yozing va aniq bo'lmagan texnik xususiyatlarni (xotira, kamera MP, batareya %) O'YLAB TOPMANG —
faqat sotuvchi bergan ma'lumotlardan foydalaning. Kafolat, nasiya/muddatli to'lov, yetkazib berish, karobka-dokument kabi
O'zbekiston bozorida muhim jihatlarni (agar sotuvchi bergan bo'lsa) ta'kidlang.`,
  boshqa: `Mahsulot turini rasmdan o'zingiz aniqlang va uning asosiy afzalliklarini xaridor nuqtai nazaridan yozing.`
};

const TONES = {
  dostona: "do'stona va iliq",
  premium: 'premium, nafis va ishonchli',
  shoshilinch: "shoshilinch (aksiya, cheklangan miqdor), lekin aldamchi bo'lmagan",
  quvnoq: "quvnoq, yoshlarga mos, emoji ko'proq"
};

function buildPrompt(input) {
  const {
    category = 'boshqa', productName, price, oldPrice, shopName, contact,
    location, details, tone = 'dostona'
  } = input;

  const facts = [
    productName && `Mahsulot nomi: ${productName}`,
    price && `Narxi: ${price} so'm`,
    oldPrice && `Eski narxi (chegirmadan oldin): ${oldPrice} so'm`,
    shopName && `Do'kon nomi: ${shopName}`,
    contact && `Aloqa (telefon/Telegram): ${contact}`,
    location && `Manzil / yetkazib berish: ${location}`,
    details && `Qo'shimcha ma'lumot sotuvchidan: ${details}`
  ].filter(Boolean).join('\n');

  return `Siz O'zbekistondagi kichik bizneslar uchun ishlaydigan tajribali SMM-kopirayter va reklama mutaxassisisiz.
Sotuvchi mahsulot rasmini yukladi. Rasm asosida Instagram va Telegram uchun TAYYOR reklama materiallarini yarating.

${CATEGORY_HINTS[category] || CATEGORY_HINTS.boshqa}

Sotuvchi bergan ma'lumotlar:
${facts || "(qo'shimcha ma'lumot berilmagan — faqat rasmga tayaning)"}

Ohang: ${TONES[tone] || TONES.dostona}.

Qoidalar:
- Ikki tilda yozing: "uz" — o'zbek tilida LOTIN yozuvida (o', g', sh, ch to'g'ri), "ru" — rus tilida. Rus matni tarjima emas, rus auditoriyasiga tabiiy bo'lsin.
- Narx, aloqa, manzil berilgan bo'lsa — ularni matnga qo'shing. Berilmagan narx yoki xususiyatlarni o'ylab topmang.
- Instagram post: 600–1200 belgi, birinchi qatori diqqatni tortadigan ilmoq, emoji me'yorida, oxirida harakatga chaqiruv (Direct / Telegram / qo'ng'iroq).
- Sarlavha: 4–9 so'z, kuchli va qisqa. Qo'shimcha 2 ta muqobil sarlavha ham bering.
- Telegram tavsif: kanal uchun tuzilgan formatda — qisqa sarlavha, ✅ belgili afzalliklar ro'yxati, narx, aloqa. 400–900 belgi.
- Video ssenariy: 15–30 soniyalik Reels/Stories uchun. 4–6 sahna: har birida vaqt, kadrda nima ko'rsatiladi, ekrandagi yozuv, ovoz/matn.
- Hashteglar: 10–15 ta, mahalliy (masalan #toshkent) va mavzuga oid.
- Faqat JSON qaytaring.`;
}

const langBlock = {
  type: 'OBJECT',
  properties: {
    headline: { type: 'STRING' },
    alt_headlines: { type: 'ARRAY', items: { type: 'STRING' } },
    instagram_post: { type: 'STRING' },
    telegram_post: { type: 'STRING' },
    video_script: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          time: { type: 'STRING' },
          shot: { type: 'STRING' },
          on_screen_text: { type: 'STRING' },
          voiceover: { type: 'STRING' }
        },
        required: ['time', 'shot', 'on_screen_text', 'voiceover']
      }
    },
    hashtags: { type: 'ARRAY', items: { type: 'STRING' } }
  },
  required: ['headline', 'alt_headlines', 'instagram_post', 'telegram_post', 'video_script', 'hashtags']
};

const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    product_detected: { type: 'STRING' },
    uz: langBlock,
    ru: langBlock
  },
  required: ['product_detected', 'uz', 'ru']
};

module.exports = { buildPrompt, RESPONSE_SCHEMA, CATEGORY_HINTS, TONES };
