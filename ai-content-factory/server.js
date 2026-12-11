// AI Content Factory — server
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// .env ni o'qish (qo'shimcha kutubxonasiz)
try {
  for (const line of fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch {}

const express = require('express');
const db = require('./lib/db');
const { PLANS } = require('./lib/plans');
const { generateContent } = require('./lib/gemini');
const { CATEGORY_HINTS, TONES } = require('./lib/prompt');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const FREE_POSTS = Number(process.env.FREE_POSTS ?? 3);
const ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

app.use(express.json({ limit: '8mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const publicUser = u => {
  db.refreshPlan(u);
  return {
    phone: u.phone, shopName: u.shopName, credits: u.credits,
    plan: u.plan ? { id: u.plan.id, name: PLANS[u.plan.id]?.name, until: u.plan.until } : null
  };
};

function auth(req, res, next) {
  const token = (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const user = db.userByToken(token);
  if (!user) return res.status(401).json({ error: 'Iltimos, tizimga kiring' });
  req.user = user;
  req.token = token;
  next();
}

function adminAuth(req, res, next) {
  const key = req.get('x-admin-key') || '';
  const expected = process.env.ADMIN_KEY || '';
  const ok = expected && expected !== 'change-me' && key.length === expected.length &&
    crypto.timingSafeEqual(Buffer.from(key), Buffer.from(expected));
  if (!ok) return res.status(403).json({ error: 'Admin kaliti noto\'g\'ri yoki sozlanmagan' });
  next();
}

// Oddiy rate-limit: bir foydalanuvchi daqiqasiga 5 ta generatsiya
const hits = new Map();
function rateLimit(req, res, next) {
  const now = Date.now();
  const list = (hits.get(req.user.id) || []).filter(t => now - t < 60000);
  if (list.length >= 5) return res.status(429).json({ error: 'Juda tez! Bir daqiqadan so\'ng qayta urinib ko\'ring.' });
  list.push(now);
  hits.set(req.user.id, list);
  next();
}

// ---------- Ochiq ma'lumotlar ----------
app.get('/api/config', (req, res) => {
  res.json({
    plans: Object.values(PLANS),
    freePosts: FREE_POSTS,
    categories: Object.keys(CATEGORY_HINTS),
    tones: TONES,
    demo: process.env.DEMO_MODE === '1',
    payment: {
      card: process.env.PAYMENT_CARD || '',
      cardHolder: process.env.PAYMENT_CARD_HOLDER || '',
      telegram: process.env.PAYMENT_TELEGRAM || ''
    }
  });
});

// ---------- Auth ----------
app.post('/api/register', (req, res) => {
  const { phone, password, shopName } = req.body || {};
  const id = db.normalizePhone(phone);
  if (id.length < 9) return res.status(400).json({ error: 'Telefon raqamni to\'g\'ri kiriting' });
  if (!password || password.length < 6) return res.status(400).json({ error: 'Parol kamida 6 belgi bo\'lsin' });
  try {
    const user = db.createUser({ phone: id, password, shopName: String(shopName || '').slice(0, 80), freePosts: FREE_POSTS });
    res.json({ token: db.createSession(user.id), user: publicUser(user) });
  } catch (e) {
    res.status(409).json({ error: e.message });
  }
});

app.post('/api/login', (req, res) => {
  const { phone, password } = req.body || {};
  const user = db.getUser(db.normalizePhone(phone));
  if (!user || !password || !db.checkPassword(password, user.password)) {
    return res.status(401).json({ error: 'Telefon yoki parol noto\'g\'ri' });
  }
  res.json({ token: db.createSession(user.id), user: publicUser(user) });
});

app.post('/api/logout', auth, (req, res) => { db.deleteSession(req.token); res.json({ ok: true }); });
app.get('/api/me', auth, (req, res) => res.json({ user: publicUser(req.user) }));
app.get('/api/history', auth, (req, res) => res.json({ items: db.getHistory(req.user.id) }));

// ---------- Generatsiya ----------
app.post('/api/generate', auth, rateLimit, async (req, res) => {
  const b = req.body || {};
  const m = /^data:([\w/+.-]+);base64,(.+)$/.exec(b.image || '');
  if (!m) return res.status(400).json({ error: 'Mahsulot rasmini yuklang' });
  const mimeType = m[1].toLowerCase();
  if (!ALLOWED_MIME.includes(mimeType)) return res.status(400).json({ error: 'Faqat JPG, PNG yoki WEBP rasm' });
  if (Buffer.byteLength(m[2], 'base64') > MAX_IMAGE_BYTES) return res.status(413).json({ error: 'Rasm juda katta (4 MB gacha)' });

  const clip = (v, n = 300) => (v == null ? '' : String(v).trim().slice(0, n));
  const input = {
    category: CATEGORY_HINTS[b.category] ? b.category : 'boshqa',
    tone: TONES[b.tone] ? b.tone : 'dostona',
    productName: clip(b.productName, 120),
    price: clip(b.price, 40),
    oldPrice: clip(b.oldPrice, 40),
    shopName: clip(b.shopName || req.user.shopName, 80),
    contact: clip(b.contact, 80),
    location: clip(b.location, 150),
    details: clip(b.details, 800)
  };

  if (!db.consumeCredit(req.user)) {
    return res.status(402).json({ error: 'Postlar tugadi. Iltimos, paket sotib oling.', needPlan: true });
  }
  try {
    const result = await generateContent(input, { mimeType, base64: m[2] });
    const item = { id: Date.now().toString(36), createdAt: new Date().toISOString(), input, result };
    db.addHistory(req.user.id, item);
    res.json({ item, user: publicUser(req.user) });
  } catch (e) {
    db.refundCredit(req.user); // muvaffaqiyatsiz bo'lsa post qaytariladi
    console.error('[generate]', e.message);
    const status = e.status === 429 ? 503 : (e.status >= 400 && e.status < 600 ? e.status : 500);
    const msg = e.status === 429
      ? 'AI xizmati hozir band (bepul limit). Bir ozdan so\'ng urinib ko\'ring — post hisobingizdan yechilmadi.'
      : `Kontent yaratib bo'lmadi: ${String(e.message).replace(/\.+$/, "")}. Post hisobingizdan yechilmadi.`;
    res.status(status).json({ error: msg, user: publicUser(req.user) });
  }
});

// ---------- Buyurtma (to'lov) ----------
app.post('/api/orders', auth, (req, res) => {
  const plan = PLANS[req.body?.planId];
  if (!plan) return res.status(400).json({ error: 'Tarif topilmadi' });
  const order = db.createOrder(req.user, plan);
  res.json({ order, plan });
});

// ---------- Admin ----------
app.get('/api/admin/orders', adminAuth, (req, res) => res.json({ orders: db.listOrders() }));

app.post('/api/admin/orders/:id/confirm', adminAuth, (req, res) => {
  const order = db.getOrder(req.params.id);
  if (!order) return res.status(404).json({ error: 'Buyurtma topilmadi' });
  if (order.status === 'paid') return res.status(409).json({ error: 'Allaqachon tasdiqlangan' });
  const user = db.getUser(order.userId);
  db.addPlan(user, PLANS[order.planId]);
  order.status = 'paid';
  order.paidAt = new Date().toISOString();
  db.save();
  res.json({ order, user: publicUser(user) });
});

app.post('/api/admin/orders/:id/reject', adminAuth, (req, res) => {
  const order = db.getOrder(req.params.id);
  if (!order || order.status !== 'pending') return res.status(404).json({ error: 'Kutilayotgan buyurtma topilmadi' });
  order.status = 'rejected';
  db.save();
  res.json({ order });
});

app.listen(PORT, () => {
  const mode = process.env.DEMO_MODE === '1' ? 'DEMO' : (process.env.GEMINI_API_KEY ? process.env.GEMINI_MODEL || 'gemini-2.5-flash' : 'KALIT YO\'Q!');
  console.log(`AI Content Factory: http://localhost:${PORT}  (AI: ${mode})`);
});
