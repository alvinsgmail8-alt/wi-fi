// Service Worker: ilova qobig'ini keshlaydi — internet sekin yoki yo'q bo'lsa ham ochiladi.
// Foydalanuvchi ma'lumotlari (/api/...) va ob-havo hech qachon keshlanmaydi.
const CACHE = "kiyim-v1";
const SHELL = ["/", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/apple-touch-icon.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  // Sahifa: avval internetdan (yangi versiya), bo'lmasa keshdan
  if (e.request.mode === "navigate") {
    e.respondWith(fetch(e.request).then(r => {
      const copy = r.clone(); caches.open(CACHE).then(c => c.put("/", copy)); return r;
    }).catch(() => caches.match("/")));
    return;
  }
  // Ikonka va manifest: keshdan, bo'lmasa internetdan
  e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request)));
});
