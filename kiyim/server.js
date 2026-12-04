"use strict";
// "Ertaga nima kiyaman" — server: ro'yxatdan o'tish, login, garderobni saqlash, ob-havo proksi.
// Tashqi kutubxonalar kerak emas: Node 22+ (node:sqlite, crypto, http).
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");

const PORT = +process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const OWM_KEY = process.env.OWM_KEY || "";
// Admin: shu login bilan kirgan foydalanuvchi barcha foydalanuvchilar rasmlarini ko'ra oladi
const ADMIN_USERNAME = (process.env.ADMIN_USERNAME || "").trim().toLowerCase();
const TASHKENT = { lat: 41.2995, lon: 69.2401 };
// Odatda kirish faqat ochiq oyna davomida (sessionStorage), serverda ko'pi bilan 12 soat.
// "Meni eslab qol" belgilansa — 30 kun.
const SESSION_HOURS = 12, REMEMBER_DAYS = 30;
const MAX_BODY = 3 * 1024 * 1024; // bitta so'rov uchun 3 MB (rasm ~50-150 KB)
const MAX_ITEMS = 500;

fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, "kiyim.db"));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    pass_hash TEXT NOT NULL, salt TEXT NOT NULL,
    settings TEXT NOT NULL DEFAULT '{}',
    created INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS sessions(
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS items(
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    id TEXT NOT NULL, data TEXT NOT NULL, updated INTEGER NOT NULL,
    PRIMARY KEY(user_id, id));
`);

const q = {
  userByName: db.prepare("SELECT * FROM users WHERE username = ?"),
  userById: db.prepare("SELECT id, username, settings FROM users WHERE id = ?"),
  addUser: db.prepare("INSERT INTO users(username, pass_hash, salt, created) VALUES (?,?,?,?)"),
  setSettings: db.prepare("UPDATE users SET settings = ? WHERE id = ?"),
  addSession: db.prepare("INSERT INTO sessions(token_hash, user_id, expires) VALUES (?,?,?)"),
  session: db.prepare("SELECT user_id FROM sessions WHERE token_hash = ? AND expires > ?"),
  delSession: db.prepare("DELETE FROM sessions WHERE token_hash = ?"),
  purgeSessions: db.prepare("DELETE FROM sessions WHERE expires <= ?"),
  items: db.prepare("SELECT data FROM items WHERE user_id = ? ORDER BY updated"),
  countItems: db.prepare("SELECT COUNT(*) n FROM items WHERE user_id = ?"),
  putItem: db.prepare(`INSERT INTO items(user_id, id, data, updated) VALUES (?,?,?,?)
                       ON CONFLICT(user_id, id) DO UPDATE SET data = excluded.data, updated = excluded.updated`),
  hasItem: db.prepare("SELECT 1 FROM items WHERE user_id = ? AND id = ?"),
  delItem: db.prepare("DELETE FROM items WHERE user_id = ? AND id = ?"),
  adminUsers: db.prepare(`SELECT u.id, u.username, u.created, COUNT(i.id) AS items, MAX(i.updated) AS lastUpload
                          FROM users u LEFT JOIN items i ON i.user_id = u.id
                          GROUP BY u.id ORDER BY u.created DESC`),
};

/* ---------- yordamchilar ---------- */
const sha256 = s => crypto.createHash("sha256").update(s).digest("hex");
function hashPassword(pw, salt) {
  return crypto.scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 }).toString("hex");
}
function send(res, status, body, headers = {}) {
  const json = typeof body === "string" ? body : JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers });
  res.end(json);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", c => {
      size += c.length;
      if (size > MAX_BODY) { reject(Object.assign(new Error("So'rov juda katta"), { status: 413 })); req.destroy(); }
      else chunks.push(c);
    });
    req.on("end", () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {}); }
      catch { reject(Object.assign(new Error("JSON noto'g'ri"), { status: 400 })); }
    });
    req.on("error", reject);
  });
}
function cookies(req) {
  return Object.fromEntries((req.headers.cookie || "").split(/;\s*/).filter(Boolean).map(c => {
    const i = c.indexOf("="); return [c.slice(0, i), decodeURIComponent(c.slice(i + 1))];
  }));
}
function isHttps(req) { return req.headers["x-forwarded-proto"] === "https"; }
function sessionCookie(req, token, maxAge) {
  return `sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isHttps(req) ? "; Secure" : ""}`;
}
// Token "Authorization: Bearer ..." sarlavhasida keladi (cookie ishlatilmaydi — sayt har safar login so'raydi)
function bearer(req) {
  const h = req.headers.authorization || ""; return h.startsWith("Bearer ") ? h.slice(7) : null;
}
function currentUser(req) {
  const t = bearer(req); if (!t) return null;
  const s = q.session.get(sha256(t), Date.now()); if (!s) return null;
  return q.userById.get(s.user_id) || null;
}
// avvalgi versiyadagi 1 yillik cookie'ni o'chirish
const CLEAR_OLD_COOKIE = req => ({ "Set-Cookie": sessionCookie(req, "", 0) });
function startSession(req, res, userId, remember) {
  const token = crypto.randomBytes(32).toString("base64url");
  q.addSession.run(sha256(token), userId, Date.now() + (remember ? REMEMBER_DAYS * 864e5 : SESSION_HOURS * 3600e3));
  return token;
}

// Login/ro'yxatdan o'tishga urinishlarni cheklash (IP bo'yicha, 15 daqiqada 20 ta)
const attempts = new Map();
function tooMany(req) {
  const ip = (req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
  const now = Date.now(), a = (attempts.get(ip) || []).filter(t => now - t < 15 * 60e3);
  a.push(now); attempts.set(ip, a);
  return a.length > 20;
}

// Kiyim obyektini tekshirish — faqat kerakli maydonlar saqlanadi
const CATS = ["top", "bottom", "dress", "outer", "shoes", "hat", "scarf", "accessory"];
function cleanItem(it) {
  if (!it || typeof it !== "object") return null;
  if (typeof it.id !== "string" || !/^[a-z0-9]{4,40}$/.test(it.id)) return null;
  if (typeof it.img !== "string" || !/^data:image\/(jpeg|png|webp);base64,/.test(it.img) || it.img.length > 2e6) return null;
  if (!CATS.includes(it.cat)) return null;
  return {
    id: it.id, img: it.img, cat: it.cat,
    name: String(it.name || "").slice(0, 80),
    color: String(it.color || "kulrang").slice(0, 30),
    warmth: Math.min(5, Math.max(1, Math.round(+it.warmth || 3))),
    style: ["any", "casual", "formal", "sport"].includes(it.style) ? it.style : "any",
    water: !!it.water,
    worn: Array.isArray(it.worn) ? it.worn.filter(n => Number.isFinite(n)).slice(-20) : [],
    added: Number.isFinite(it.added) ? it.added : Date.now(),
  };
}

// OpenWeatherMap proksi — kalit serverda qoladi, javob 20 daqiqa keshlanadi
let owmCache = { at: 0, body: null };
async function owmForecast() {
  if (!OWM_KEY) return null;
  if (owmCache.body && Date.now() - owmCache.at < 20 * 60e3) return owmCache.body;
  const r = await fetch(`https://api.openweathermap.org/data/2.5/forecast?lat=${TASHKENT.lat}&lon=${TASHKENT.lon}&units=metric&appid=${OWM_KEY}`);
  if (!r.ok) throw new Error("OWM " + r.status);
  owmCache = { at: Date.now(), body: await r.text() };
  return owmCache.body;
}

/* ---------- marshrutlar ---------- */
const INDEX = path.join(__dirname, "index.html");
const STATIC = {
  "/manifest.webmanifest": ["manifest.webmanifest", "application/manifest+json", "public, max-age=3600"],
  "/sw.js": ["sw.js", "text/javascript; charset=utf-8", "no-cache"],
  "/favicon.ico": ["icons/favicon-32.png", "image/png", "public, max-age=604800"],
};
for (const f of fs.readdirSync(path.join(__dirname, "public", "icons")))
  if (f.endsWith(".png")) STATIC["/icons/" + f] = ["icons/" + f, "image/png", "public, max-age=604800"];
async function handle(req, res) {
  const url = new URL(req.url, "http://x");
  const p = url.pathname, m = req.method;

  if (m === "GET" && (p === "/" || p === "/index.html")) {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" });
    return fs.createReadStream(INDEX).pipe(res);
  }
  if (m === "GET" && p === "/health") return send(res, 200, { ok: true });
  // PWA fayllari (manifest, service worker, ikonkalar)
  if (m === "GET" && STATIC[p]) {
    const [file, type, cache] = STATIC[p];
    res.writeHead(200, { "Content-Type": type, "Cache-Control": cache });
    return fs.createReadStream(path.join(__dirname, "public", file)).pipe(res);
  }

  if (m === "POST" && (p === "/api/register" || p === "/api/login")) {
    if (tooMany(req)) return send(res, 429, { error: "Juda ko'p urinish. 15 daqiqadan keyin qayta urinib ko'ring." });
    const b = await readBody(req);
    const username = String(b.username || "").trim(), password = String(b.password || "");
    if (p === "/api/register") {
      if (!/^[\p{L}\p{N}_.-]{3,30}$/u.test(username)) return send(res, 400, { error: "Login 3–30 belgi bo'lsin (harf, raqam, _ . -)" });
      if (password.length < 6) return send(res, 400, { error: "Parol kamida 6 belgi bo'lsin" });
      if (q.userByName.get(username)) return send(res, 409, { error: "Bu login band. Boshqasini tanlang yoki kiring." });
      const salt = crypto.randomBytes(16).toString("hex");
      const { lastInsertRowid } = q.addUser.run(username, hashPassword(password, salt), salt, Date.now());
      return send(res, 200, { username, token: startSession(req, res, Number(lastInsertRowid), b.remember === true) }, CLEAR_OLD_COOKIE(req));
    }
    const u = q.userByName.get(username);
    const ok = u && crypto.timingSafeEqual(Buffer.from(hashPassword(password, u.salt), "hex"), Buffer.from(u.pass_hash, "hex"));
    if (!ok) return send(res, 401, { error: "Login yoki parol noto'g'ri" });
    return send(res, 200, { username: u.username, token: startSession(req, res, u.id, b.remember === true) }, CLEAR_OLD_COOKIE(req));
  }

  if (m === "POST" && p === "/api/logout") {
    const t = bearer(req); if (t) q.delSession.run(sha256(t));
    return send(res, 200, { ok: true }, CLEAR_OLD_COOKIE(req));
  }

  if (!p.startsWith("/api/")) return send(res, 404, { error: "Topilmadi" });

  // quyidagilar uchun login shart
  const user = currentUser(req);
  if (!user) return send(res, 401, { error: "Avval tizimga kiring" });

  const isAdmin = !!ADMIN_USERNAME && user.username.toLowerCase() === ADMIN_USERNAME;
  if (m === "GET" && p === "/api/me") {
    return send(res, 200, { username: user.username, settings: JSON.parse(user.settings), hasOwm: !!OWM_KEY, isAdmin });
  }

  // ---- faqat admin uchun (faqat ko'rish) ----
  if (p.startsWith("/api/admin/")) {
    if (!isAdmin) return send(res, 403, { error: "Ruxsat yo'q" });
    if (m === "GET" && p === "/api/admin/users") return send(res, 200, q.adminUsers.all());
    const am = p.match(/^\/api\/admin\/users\/(\d+)\/items$/);
    if (m === "GET" && am) return send(res, 200, "[" + q.items.all(+am[1]).map(r => r.data).join(",") + "]");
    return send(res, 404, { error: "Topilmadi" });
  }
  if (m === "PUT" && p === "/api/settings") {
    const b = await readBody(req);
    const s = { sens: ["-3", "0", "3"].includes(String(b.sens)) ? String(b.sens) : "0",
                occ: ["casual", "formal", "sport"].includes(b.occ) ? b.occ : "casual" };
    q.setSettings.run(JSON.stringify(s), user.id);
    return send(res, 200, s);
  }
  if (m === "GET" && p === "/api/items") {
    return send(res, 200, "[" + q.items.all(user.id).map(r => r.data).join(",") + "]");
  }
  const im = p.match(/^\/api\/items\/([a-z0-9]{4,40})$/);
  if (im && m === "PUT") {
    const it = cleanItem({ ...(await readBody(req)), id: im[1] });
    if (!it) return send(res, 400, { error: "Kiyim ma'lumoti noto'g'ri" });
    if (!q.hasItem.get(user.id, it.id) && q.countItems.get(user.id).n >= MAX_ITEMS)
      return send(res, 400, { error: `Ko'pi bilan ${MAX_ITEMS} ta kiyim saqlash mumkin` });
    q.putItem.run(user.id, it.id, JSON.stringify(it), Date.now());
    return send(res, 200, { ok: true });
  }
  if (im && m === "DELETE") { q.delItem.run(user.id, im[1]); return send(res, 200, { ok: true }); }

  if (m === "GET" && p === "/api/owm") {
    try {
      const body = await owmForecast();
      return body ? send(res, 200, body) : send(res, 404, { error: "OWM kaliti sozlanmagan" });
    } catch (e) { return send(res, 502, { error: e.message }); }
  }
  return send(res, 404, { error: "Topilmadi" });
}

http.createServer((req, res) => {
  handle(req, res).catch(e => {
    if (!res.headersSent) send(res, e.status || 500, { error: e.status ? e.message : "Server xatosi" });
    if (!e.status) console.error(e);
  });
}).listen(PORT, () => console.log(`Kiyim serveri: http://localhost:${PORT}  (ma'lumotlar: ${DATA_DIR})`));

setInterval(() => q.purgeSessions.run(Date.now()), 6 * 3600e3).unref();
