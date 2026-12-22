// Indecwo Hop service worker: tez ochilish + muqova rasmlarni keshlash.
// API va o'yin fayllari (iframe) har doim tarmoqdan keladi.
const VER = 'ih-v1';

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VER).then(c => c.add('/index.html')).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VER).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;

  // Sahifa: avval tarmoq, internet bo'lmasa keshdan
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then(r => {
          if (r.ok) { const copy = r.clone(); caches.open(VER).then(c => c.put('/index.html', copy)); }
          return r;
        })
        .catch(() => caches.match('/index.html'))
    );
    return;
  }

  // Rasmlar (nomlari har safar yangi, shuning uchun keshdan olish xavfsiz)
  if (req.destination === 'image') {
    e.respondWith(
      caches.match(req).then(hit => hit || fetch(req).then(r => {
        if (r.ok || r.type === 'opaque') { const copy = r.clone(); caches.open(VER).then(c => c.put(req, copy)); }
        return r;
      }))
    );
  }
});
