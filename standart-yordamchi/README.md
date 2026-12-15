# 📘 Standartlar bo'yicha AI-yordamchi

Laboratoriya va sifat bo'limlari uchun ichki yordamchi. O'zDSt, GOST, ISO/IEC standartlari va
ichki yo'riqnomalarni yuklaysiz, so'ng oddiy tilda savol berasiz, masalan:

> "Maishiy elektr asboblarida qochqin toki qanday sinaladi va me'yori qancha?"

Javob **hujjat nomi va sahifasi** bilan keladi: `[1]`, `[2]`… havolani bossangiz, asl parcha ochiladi.
AI javobni faqat yuklangan hujjatlar asosida yozadi. Manbada javob bo'lmasa, o'zidan o'ylab topmay,
"topilmadi" deydi.

## Imkoniyatlari

| | |
|---|---|
| Formatlar | PDF, DOCX, TXT, **MHT** (brauzerda "Сохранить как" qilingan sahifa, masalan meganorm.ru dan), HTML, rasmlar |
| Skaner hujjatlar | Matni yo'q PDF sahifalar va MHT ichidagi sahifa rasmlari **OCR** qilinadi (rus, o'zbek lotin/kirill, ingliz) |
| Tillar | Savolni o'zbekcha (lotin/kirill) yoki ruscha bering. AI ruscha standartdan o'zbekcha javob beradi |
| AI'siz rejim | "Qidirish" tugmasi API kalitisiz ham ishlaydi (oddiy matnli qidiruv) |
| Maxfiylik | Hujjatlar bazasi kompyuteringizda (`data/`) saqlanadi. AI'ga faqat savolga mos 10-12 ta parcha yuboriladi |

## Qanday ishlaydi

1. **Indekslash:** hujjat sahifalarga, sahifa ~1200 belgilik bo'laklarga bo'linadi va SQLite FTS5
   (trigram) qidiruv bazasiga yoziladi. Trigram qidiruv o'zbek va rus tillaridagi qo'shimchalarga
   chidamli: "напряжен" so'zi "напряжения", "напряжении" kabi shakllarni ham topadi.
2. **Qidiruv:** AI savoldan o'zbekcha, ruscha va inglizcha kalit so'zlar tuzadi
   ("qochqin toki" → "ток утечки", "leakage current"), baza eng mos parchalarni topadi.
3. **Javob:** Claude parchalarni o'qib, manbaga havola bilan javob yozadi.

## O'rnatish (Windows)

1. [Python 3.11+](https://www.python.org/downloads/) ni o'rnating ("Add to PATH" belgisini qo'ying).
2. **OCR uchun** (skaner hujjatlar bo'lsa): [Tesseract](https://github.com/UB-Mannheim/tesseract/wiki)
   ni o'rnating. O'rnatishda *Additional language data* bo'limida **Russian** va **Uzbek** ni belgilang.
   So'ng `C:\Program Files\Tesseract-OCR` papkasini PATH'ga qo'shing.
3. Shu papkada buyruqlar oynasini (cmd) ochib:

```bash
pip install -r requirements.txt
```

4. Claude API kalitini oling: [console.anthropic.com](https://console.anthropic.com) → API Keys.
   Kalitni muhit o'zgaruvchisi sifatida o'rnating:

```bash
setx ANTHROPIC_API_KEY "sk-ant-..."
```

5. Yangi cmd oynasida ishga tushiring:

```bash
uvicorn app:app --host 0.0.0.0 --port 8000
```

6. Brauzerda `http://localhost:8000` ni oching. Hamkasblar esa `http://<kompyuteringiz-IP>:8000`
   orqali kiradi (bitta kompyuterni server qilib, butun bo'lim ishlatishi mumkin).

### Linux

```bash
sudo apt install tesseract-ocr tesseract-ocr-rus tesseract-ocr-uzb tesseract-ocr-uzb-cyrl
```

```bash
pip install -r requirements.txt
```

```bash
ANTHROPIC_API_KEY=sk-ant-... uvicorn app:app --host 0.0.0.0 --port 8000
```

## Sozlamalar (muhit o'zgaruvchilari)

| O'zgaruvchi | Standart qiymati | Vazifasi |
|---|---|---|
| `ANTHROPIC_API_KEY` | — | Claude API kaliti |
| `STANDART_MODEL` | `claude-opus-5-5` | Javob beradigan model |
| `STANDART_DATA` | `./data` | Hujjatlar va indeks saqlanadigan papka |
| `STANDART_OCR_LANGS` | `rus+uzb+uzb_cyrl+eng` | OCR tillari |

## Narxi

Bitta savol taxminan 6–10 ming token kiritish va 0.5–1.5 ming token chiqarishni oladi. Bu
`claude-opus-5-5` narxlarida **bir savol uchun taxminan $0.03–0.07** degani. OCR va qidiruv bepul,
ular kompyuteringizda ishlaydi.

## Muhim

- AI javobi yordamchi vosita. Rasmiy hujjat (bayonnoma, sertifikat) uchun raqam va bandlarni
  asl standartdan tekshiring, ayniqsa OCR qilingan sahifalarda.
- Standartning **amaldagi tahririni** yuklang. Eskisi kerak bo'lsa (eski sertifikatlar uchun),
  ikkalasini ham saqlang, AI manbada qaysi tahrir ekanini ko'rsatadi.
- Standartlar mualliflik huquqi bilan himoyalangan bo'lishi mumkin. Bazani faqat tashkilot ichida
  ishlating.

## Railway'ga joylash

1. Railway'da yangi servis yarating: manba sifatida shu GitHub omborini tanlang va
   **Root Directory** = `standart-yordamchi` deb belgilang. `Dockerfile` avtomatik topiladi.
2. Servisga **Volume** ulang, Mount Path = `/data`. Busiz qayta joylashda hujjatlar o'chib ketadi.
3. **Variables** bo'limiga quyidagilarni qo'shing:
   - `ANTHROPIC_API_KEY` — Claude kaliti;
   - `APP_PASSWORD` — saytga kirish paroli (login: `admin`, `APP_USER` bilan o'zgartiriladi).
4. **Settings → Networking → Generate Domain** orqali sayt manzilini oling.

`APP_PASSWORD` o'rnatilmasa, sayt parolsiz ochiq bo'ladi. Uni internetga chiqarishda albatta qo'ying.
