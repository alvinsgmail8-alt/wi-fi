// DEMO_MODE=1 bo'lganda Gemini'ga murojaat qilmasdan namuna javob qaytaradi (sinov uchun).
function demoResult(input) {
  const name = input.productName || (input.category === 'telefon' ? 'Smartfon' : 'Yangi ko\'ylak');
  const price = input.price ? `${input.price} so'm` : 'narxini Direct\'da so\'rang';
  const contact = input.contact || '@dokon_admin';
  const scene = (time, shot, txt, vo) => ({ time, shot, on_screen_text: txt, voiceover: vo });
  return {
    product_detected: `[DEMO] ${name}`,
    uz: {
      headline: `${name} — uslubingizni yangilang!`,
      alt_headlines: [`Yangi kelgan: ${name}`, `${name} cheklangan miqdorda`],
      instagram_post: `✨ ${name} endi bizda!\n\nSifat, qulaylik va zamonaviy dizayn — barchasi bitta mahsulotda.\n\n💰 Narxi: ${price}\n🚚 Toshkent bo'ylab yetkazib berish\n\n📩 Buyurtma uchun Direct'ga yozing yoki ${contact}\n\n[Bu DEMO matn — haqiqiy natija uchun GEMINI_API_KEY kiriting]`,
      telegram_post: `🔥 ${name}\n\n✅ Yuqori sifat\n✅ Zamonaviy dizayn\n✅ Tez yetkazib berish\n\n💰 ${price}\n📞 ${contact}`,
      video_script: [
        scene('0–3 s', 'Mahsulot yaqin plandan, sekin aylanadi', 'YANGI!', `${name} keldi!`),
        scene('3–10 s', 'Detallar: mato / ekran, ranglar', 'Sifat kafolati', 'Har bir detal puxta.'),
        scene('10–15 s', 'Narx yozuvi chiqadi', price, 'Hoziroq buyurtma bering!')
      ],
      hashtags: ['#toshkent', '#onlinedokon', '#yangi', '#aksiya', '#uzbekistan']
    },
    ru: {
      headline: `${name} — обновите свой стиль!`,
      alt_headlines: [`Новинка: ${name}`, `${name} — количество ограничено`],
      instagram_post: `✨ ${name} уже в наличии!\n\nКачество, удобство и современный дизайн.\n\n💰 Цена: ${price}\n🚚 Доставка по Ташкенту\n\n📩 Пишите в Direct или ${contact}\n\n[DEMO-текст]`,
      telegram_post: `🔥 ${name}\n\n✅ Высокое качество\n✅ Современный дизайн\n✅ Быстрая доставка\n\n💰 ${price}\n📞 ${contact}`,
      video_script: [
        scene('0–3 с', 'Крупный план товара', 'НОВИНКА!', `${name} уже здесь!`),
        scene('3–10 с', 'Детали и цвета', 'Гарантия качества', 'Продумана каждая деталь.'),
        scene('10–15 с', 'Появляется цена', price, 'Заказывайте сейчас!')
      ],
      hashtags: ['#ташкент', '#магазин', '#новинка', '#акция', '#узбекистан']
    }
  };
}
module.exports = { demoResult };
