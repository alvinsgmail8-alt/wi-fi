// Oddiy JSON-fayl ma'lumotlar bazasi (kichik loyiha uchun yetarli).
// Ko'p foydalanuvchiga o'sganda PostgreSQL / SQLite ga o'tkazing.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FILE = path.join(__dirname, '..', 'data', 'db.json');
let state = { users: {}, sessions: {}, orders: [], history: {} };

function load() {
  try {
    state = { ...state, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) };
  } catch (e) {
    if (e.code !== 'ENOENT') console.error('db.json o\'qilmadi:', e.message);
  }
}

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const tmp = FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
    fs.renameSync(tmp, FILE);
  }, 50);
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function checkPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  const test = crypto.scryptSync(password, salt, 64);
  return crypto.timingSafeEqual(test, Buffer.from(hash, 'hex'));
}

function normalizePhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 9) return '998' + digits;
  return digits;
}

function createUser({ phone, password, shopName, freePosts }) {
  const id = normalizePhone(phone);
  if (state.users[id]) throw new Error('Bu raqam allaqachon ro\'yxatdan o\'tgan');
  state.users[id] = {
    id,
    phone: id,
    shopName: shopName || '',
    password: hashPassword(password),
    credits: freePosts,
    plan: null, // { id, until }
    createdAt: new Date().toISOString()
  };
  save();
  return state.users[id];
}

function getUser(id) { return state.users[id] || null; }

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  state.sessions[token] = { userId, createdAt: Date.now() };
  save();
  return token;
}

function userByToken(token) {
  const s = token && state.sessions[token];
  return s ? getUser(s.userId) : null;
}

function deleteSession(token) { delete state.sessions[token]; save(); }

// Pro paket muddati tugagan bo'lsa, qolgan pro-kreditlarni o'chiradi.
function refreshPlan(user) {
  if (user.plan && user.plan.until && Date.now() > user.plan.until) {
    user.credits = Math.max(0, (user.credits || 0) - (user.plan.remainingPro || 0));
    user.plan = null;
    save();
  }
  return user;
}

function consumeCredit(user) {
  refreshPlan(user);
  if (user.credits <= 0) return false;
  user.credits -= 1;
  if (user.plan && user.plan.remainingPro > 0) user.plan.remainingPro -= 1;
  save();
  return true;
}

function refundCredit(user) { user.credits += 1; save(); }

function addPlan(user, plan) {
  refreshPlan(user);
  user.credits += plan.posts;
  if (plan.days) {
    user.plan = { id: plan.id, until: Date.now() + plan.days * 86400000, remainingPro: plan.posts };
  }
  save();
}

function createOrder(user, plan) {
  const order = {
    id: 'B' + Date.now().toString(36).toUpperCase(),
    userId: user.id,
    planId: plan.id,
    amount: plan.price,
    status: 'pending',
    createdAt: new Date().toISOString()
  };
  state.orders.push(order);
  save();
  return order;
}

function listOrders() { return state.orders.slice().reverse(); }
function getOrder(id) { return state.orders.find(o => o.id === id); }

function addHistory(userId, item) {
  const list = (state.history[userId] = state.history[userId] || []);
  list.unshift(item);
  list.length = Math.min(list.length, 50);
  save();
}
function getHistory(userId) { return state.history[userId] || []; }

load();

module.exports = {
  createUser, getUser, checkPassword, normalizePhone,
  createSession, userByToken, deleteSession,
  refreshPlan, consumeCredit, refundCredit, addPlan,
  createOrder, listOrders, getOrder, save,
  addHistory, getHistory
};
