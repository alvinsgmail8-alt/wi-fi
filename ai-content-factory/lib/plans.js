// Tariflar. Narxlar so'mda.
const PLANS = {
  start: { id: 'start', name: '10 ta post', posts: 10, price: 59000, days: null },
  biznes: { id: 'biznes', name: '30 ta post', posts: 30, price: 159000, days: null },
  pro: {
    id: 'pro',
    name: 'Oylik professional paket',
    posts: 300, // adolatli foydalanish chegarasi (30 kun ichida)
    price: 349000,
    days: 30,
    unlimitedLabel: 'Cheksiz* (30 kun, 300 tagacha)'
  }
};

module.exports = { PLANS };
