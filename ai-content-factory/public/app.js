// AI Content Factory — frontend
const $ = s => document.querySelector(s);
const state = {
  token: localStorage.getItem('acf_token'),
  user: null, config: null, image: null,
  category: 'kiyim', lang: 'uz', current: null, registerMode: false, pendingPlan: null
};
const fmt = n => Number(n).toLocaleString('ru-RU').replace(/,/g, ' ');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function api(path, body, method) {
  const res = await fetch('/api' + path, {
    method: method || (body ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', ...(state.token ? { Authorization: 'Bearer ' + state.token } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error || 'Xatolik'); e.status = res.status; e.data = data; throw e; }
  return data;
}

// ---------- Holat ----------
function setUser(user) {
  state.user = user;
  const on = !!user;
  $('#userBox').hidden = !on;
  $('#loginOpen').hidden = on;
  $('#app').hidden = !on;
  $('#hero').hidden = on;
  if (on) {
    let label = `${user.credits} post`;
    if (user.plan) label += ` · PRO ${new Date(user.plan.until).toLocaleDateString('ru-RU')} gacha`;
    $('#creditBadge').textContent = label;
  }
}

async function init() {
  state.config = await api('/config');
  $('#freeNote').textContent = `Ro'yxatdan o'tganingizda ${state.config.freePosts} ta post bepul.`;
  $('#demoBanner').hidden = !state.config.demo;
  $('#tone').innerHTML = Object.entries(state.config.tones)
    .map(([k, v]) => `<option value="${k}">${esc(v[0].toUpperCase() + v.slice(1))}</option>`).join('');
  renderPlans();
  if (state.token) {
    try { setUser((await api('/me')).user); } catch { localStorage.removeItem('acf_token'); state.token = null; setUser(null); }
  } else setUser(null);
}

function renderPlans() {
  const feats = {
    start: ['10 ta to\'liq post', 'O\'zbekcha + ruscha', 'Muddatsiz'],
    biznes: ['30 ta to\'liq post', 'Har post 5 300 so\'m', 'Muddatsiz'],
    pro: ['30 kun cheksiz*', 'Barcha ohanglar', 'Ustuvor yordam', '*300 tagacha post']
  };
  $('#plans').innerHTML = state.config.plans.map(p => `
    <div class="plan ${p.id === 'biznes' ? 'hot' : ''}">
      <h3>${esc(p.name)}</h3>
      <div class="price">${fmt(p.price)} <span class="per">so'm${p.days ? ' / oy' : ''}</span></div>
      <ul>${(feats[p.id] || []).map(f => `<li>${esc(f)}</li>`).join('')}</ul>
      <button class="btn ${p.id === 'biznes' ? '' : 'ghost'} full" data-plan="${p.id}">Sotib olish</button>
    </div>`).join('');
}

// ---------- Auth ----------
function openAuth(register = false) {
  state.registerMode = register;
  $('#authTitle').textContent = register ? 'Ro\'yxatdan o\'tish' : 'Kirish';
  $('#authSubmit').textContent = register ? `Ro'yxatdan o'tish (${state.config.freePosts} post bepul)` : 'Kirish';
  $('#authSwitch').textContent = register ? 'Hisobim bor — kirish' : 'Ro\'yxatdan o\'tish';
  $('#shopRow').hidden = !register;
  $('#authErr').textContent = '';
  $('#authDlg').showModal();
}

$('#authForm').addEventListener('submit', async e => {
  e.preventDefault();
  const f = new FormData(e.target);
  try {
    const data = await api(state.registerMode ? '/register' : '/login', Object.fromEntries(f));
    state.token = data.token;
    localStorage.setItem('acf_token', data.token);
    setUser(data.user);
    $('#authDlg').close();
    if (state.pendingPlan) { buy(state.pendingPlan); state.pendingPlan = null; }
  } catch (err) { $('#authErr').textContent = err.message; }
});
$('#authSwitch').onclick = () => openAuth(!state.registerMode);
$('#loginOpen').onclick = () => openAuth(false);
$('#heroStart').onclick = () => openAuth(true);
$('#logoutBtn').onclick = async () => {
  try { await api('/logout', {}); } catch {}
  localStorage.removeItem('acf_token'); state.token = null; setUser(null);
};
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());

// ---------- Rasm ----------
// Rasmni brauzerda kichraytiramiz (1280px, JPEG) — tezroq yuklanadi va Gemini limitini tejaydi.
function loadImage(file) {
  if (!file || !file.type.startsWith('image/')) return;
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    const max = 1280, k = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    state.image = c.toDataURL('image/jpeg', 0.85);
    $('#preview').src = state.image; $('#preview').hidden = false; $('#dropText').hidden = true;
    URL.revokeObjectURL(url);
  };
  img.onerror = () => { $('#genErr').textContent = 'Rasmni o\'qib bo\'lmadi. JPG yoki PNG yuklang.'; };
  img.src = url;
}
const drop = $('#drop');
$('#file').onchange = e => loadImage(e.target.files[0]);
['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', e => loadImage(e.dataTransfer.files[0]));
document.addEventListener('paste', e => {
  const f = [...(e.clipboardData?.files || [])].find(f => f.type.startsWith('image/'));
  if (f && state.user) loadImage(f);
});

function segment(sel, cb) {
  $(sel).addEventListener('click', e => {
    const b = e.target.closest('button[data-v]'); if (!b) return;
    $(sel).querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
    cb(b.dataset.v);
  });
}
segment('#category', v => state.category = v);
segment('#langTabs', v => { state.lang = v; renderResult(); });

// ---------- Generatsiya ----------
$('#genForm').addEventListener('submit', async e => {
  e.preventDefault();
  $('#genErr').textContent = '';
  if (!state.image) { $('#genErr').textContent = 'Avval mahsulot rasmini yuklang.'; return; }
  const btn = $('#genBtn'); btn.disabled = true;
  $('#result').innerHTML = '<div class="loading"><div class="spin"></div>AI rasmni tahlil qilib, matn yozmoqda… (10–30 soniya)</div>';
  try {
    const body = { ...Object.fromEntries(new FormData(e.target)), category: state.category, image: state.image };
    const data = await api('/generate', body);
    state.current = data.item;
    setUser(data.user);
    renderResult();
    if (innerWidth < 860) $('#resultCard').scrollIntoView({ behavior: 'smooth' });
  } catch (err) {
    $('#genErr').textContent = err.message;
    if (err.data?.user) setUser(err.data.user);
    $('#result').innerHTML = '<p class="muted empty">Natija yo\'q.</p>';
    if (err.status === 402) location.hash = '#narxlar';
  } finally { btn.disabled = false; }
});

function block(title, text, extra = '') {
  return `<div class="out"><header>${title}<button class="copy" data-copy="${esc(text)}">Nusxa olish</button></header>
    <div class="body">${esc(text)}${extra}</div></div>`;
}

function renderResult() {
  const item = state.current; if (!item) return;
  const r = item.result[state.lang]; if (!r) return;
  const tags = (r.hashtags || []).map(t => t.startsWith('#') ? t : '#' + t).join(' ');
  const scenesText = (r.video_script || []).map((s, i) =>
    `${i + 1}. [${s.time}] ${s.shot}\n   ${state.lang === 'ru' ? 'Текст' : 'Yozuv'}: ${s.on_screen_text}\n   ${state.lang === 'ru' ? 'Голос' : 'Ovoz'}: ${s.voiceover}`).join('\n\n');
  const L = state.lang === 'ru'
    ? { h: '📰 Рекламный заголовок', ig: '📸 Пост для Instagram', tg: '✈️ Описание для Telegram', v: '🎬 Сценарий видео (Reels)', t: '#️⃣ Хэштеги', th: ['Время', 'Кадр', 'Текст', 'Голос'], alt: 'Варианты' }
    : { h: '📰 Reklama sarlavhasi', ig: '📸 Instagram post', tg: '✈️ Telegram tavsif', v: '🎬 Video ssenariy (Reels)', t: '#️⃣ Hashteglar', th: ['Vaqt', 'Kadr', 'Yozuv', 'Ovoz'], alt: 'Muqobil' };
  const alts = (r.alt_headlines || []).length ? `<div class="alts">${L.alt}: ${r.alt_headlines.map(esc).join(' · ')}</div>` : '';
  const table = `<table class="scenes"><tr>${L.th.map(h => `<th>${h}</th>`).join('')}</tr>${(r.video_script || []).map(s =>
    `<tr><td>${esc(s.time)}</td><td>${esc(s.shot)}</td><td>${esc(s.on_screen_text)}</td><td>${esc(s.voiceover)}</td></tr>`).join('')}</table>`;

  $('#result').innerHTML = `
    <p class="detected">AI aniqladi: ${esc(item.result.product_detected)}</p>
    ${block(L.h, r.headline, alts)}
    ${block(L.ig, r.instagram_post + '\n\n' + tags)}
    ${block(L.tg, r.telegram_post)}
    <div class="out"><header>${L.v}<button class="copy" data-copy="${esc(scenesText)}">Nusxa olish</button></header><div class="body" style="white-space:normal">${table}</div></div>
    ${block(L.t, tags)}`;
}

document.addEventListener('click', async e => {
  const c = e.target.closest('[data-copy]');
  if (c) {
    try { await navigator.clipboard.writeText(c.dataset.copy); } catch {
      const t = document.createElement('textarea'); t.value = c.dataset.copy; document.body.append(t); t.select(); document.execCommand('copy'); t.remove();
    }
    c.textContent = '✓ Nusxalandi'; c.classList.add('done');
    setTimeout(() => { c.textContent = 'Nusxa olish'; c.classList.remove('done'); }, 1500);
  }
  const p = e.target.closest('[data-plan]');
  if (p) buy(p.dataset.plan);
});

// ---------- To'lov ----------
async function buy(planId) {
  if (!state.user) { state.pendingPlan = planId; return openAuth(true); }
  try {
    const { order, plan } = await api('/orders', { planId });
    const pay = state.config.payment;
    $('#payBody').innerHTML = `
      <p><b>${esc(plan.name)}</b> — ${fmt(plan.price)} so'm</p>
      <div class="paybox">
        ${pay.card ? `Karta raqami:<br><b class="big">${esc(pay.card)}</b><br>${esc(pay.cardHolder)}<br><br>` : ''}
        To'lov izohiga buyurtma raqamini yozing:<br><b class="big">${esc(order.id)}</b>
      </div>
      <p class="muted">To'lovdan so'ng chek skrinshotini ${pay.telegram ? `<b>${esc(pay.telegram)}</b> ga ` : 'adminga '}yuboring.
      Postlar 15 daqiqa ichida hisobingizga qo'shiladi. (Click / Payme integratsiyasi keyingi bosqichda.)</p>
      <button class="btn full" data-close-pay>Tushunarli</button>`;
    $('#payDlg').showModal();
    $('[data-close-pay]').onclick = () => $('#payDlg').close();
  } catch (err) { alert(err.message); }
}

// ---------- Tarix ----------
$('#historyBtn').onclick = async () => {
  const { items } = await api('/history');
  $('#histBody').innerHTML = items.length ? items.map((it, i) => `
    <div class="hist" data-h="${i}">
      <div><b>${esc(it.result.uz?.headline)}</b><br>
      <span class="muted">${new Date(it.createdAt).toLocaleString('ru-RU')} · ${esc(it.input.productName || it.result.product_detected)}</span></div>
    </div>`).join('') : '<p class="muted">Hali post yaratilmagan.</p>';
  $('#histBody').onclick = e => {
    const h = e.target.closest('[data-h]'); if (!h) return;
    state.current = items[+h.dataset.h]; renderResult(); $('#histDlg').close();
  };
  $('#histDlg').showModal();
};

init();
