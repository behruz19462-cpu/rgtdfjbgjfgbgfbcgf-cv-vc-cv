/* Şehir Cafe Mini App: qurilmada keshlash (service worker)
   - sahifa (index.html): avval keshdan ochiladi, orqada yangilanadi
   - rasmlar (/uploads/...): bir marta yuklanadi, keyin telefondan olinadi
   - kutubxonalar (xarita, QR): keshdan
   - /api so'rovlari hech qachon keshlanmaydi (buyurtma va narxlar doim yangi) */
const VER = 'v1';
const SHELL = 'sc-shell-' + VER;
const LIBS = 'sc-libs-' + VER;
const IMGS = 'sc-img-v1';          // rasmlar keshi versiya o'zgarganda ham saqlanadi
const MAX_IMGS = 250;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.add(new Request('/', { cache: 'reload' }))).catch(() => {}).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if ((k.startsWith('sc-shell-') && k !== SHELL) || (k.startsWith('sc-libs-') && k !== LIBS)) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function trimImgs(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_IMGS; i++) await cache.delete(keys[i]);
}
function corsReq(req) { return new Request(req.url, { mode: 'cors', credentials: 'omit' }); }

// Rasm: avval telefondan, yo'q bo'lsa yuklab saqlaydi
async function imageFirst(req) {
  const cache = await caches.open(IMGS);
  const hit = await cache.match(req.url);
  if (hit) return hit;
  try {
    const sameOrigin = new URL(req.url).origin === self.location.origin;
    const res = await fetch(sameOrigin ? req : corsReq(req));
    if (res && res.ok) { cache.put(req.url, res.clone()).then(() => trimImgs(cache)).catch(() => {}); }
    return res;
  } catch (e) {
    return fetch(req); // CORS bo'lmasa oddiy yuklash (keshlanmaydi)
  }
}
// Eskisini darhol ko'rsatadi, orqada yangilaydi
async function staleWhileRevalidate(cacheName, key, makeReq) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(key);
  const net = fetch(makeReq()).then(res => { if (res && !res.redirected && (res.ok || res.type === 'opaque')) cache.put(key, res.clone()); return res; }).catch(() => null);
  if (hit && !hit.redirected) return hit;
  return (await net) || Response.error();
}
async function networkFirst(cacheName, req) {
  const cache = await caches.open(cacheName);
  try { const res = await fetch(req); if (res && (res.ok || res.type === 'opaque')) cache.put(req.url, res.clone()); return res; }
  catch (e) { const hit = await cache.match(req.url); return hit || Response.error(); }
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.pathname.startsWith('/api/') || url.pathname === '/print-receipt') return; // doim tarmoqdan

  if (url.pathname.startsWith('/uploads/')) { e.respondWith(imageFirst(req)); return; }

  if (url.origin === self.location.origin) {
    if (req.mode === 'navigate' || url.pathname === '/' || url.pathname === '/index.html') {
      // '/' ishlatiladi: Cloudflare Pages /index.html ni '/' ga yo'naltiradi, yo'naltirilgan javob esa brauzerda xato beradi
      e.respondWith(staleWhileRevalidate(SHELL, '/', () => new Request('/', { cache: 'no-cache' })));
    }
    return;
  }
  if (url.hostname === 'cdnjs.cloudflare.com') {
    e.respondWith(staleWhileRevalidate(LIBS, req.url, () => corsReq(req)));
    return;
  }
  if (url.hostname === 'telegram.org' && url.pathname.endsWith('telegram-web-app.js')) {
    e.respondWith(networkFirst(LIBS, req));
  }
  // xarita plitkalari (OSM/Esri) keshlanmaydi: hajmi katta
});

// Sahifa menyudagi rasmlarni oldindan yuklashni so'raydi (yangi mahsulot rasmlari ham)
self.addEventListener('message', e => {
  const d = e.data || {};
  if (d.type !== 'precache' || !Array.isArray(d.urls)) return;
  e.waitUntil((async () => {
    const cache = await caches.open(IMGS);
    const todo = [];
    for (const u of d.urls.slice(0, 200)) { if (typeof u === 'string' && u.includes('/uploads/') && !(await cache.match(u))) todo.push(u); }
    const worker = async () => {
      while (todo.length) {
        const u = todo.shift();
        try {
          const same = new URL(u, self.location.href).origin === self.location.origin;
          const res = await fetch(same ? u : new Request(u, { mode: 'cors', credentials: 'omit' }));
          if (res && res.ok) await cache.put(u, res);
        } catch (_) {}
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    await trimImgs(cache);
  })());
});
