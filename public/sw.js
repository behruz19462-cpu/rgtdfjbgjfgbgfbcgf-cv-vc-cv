const VERSION='playroom-shell-v1', SHELL=['/','/style.css','/app.js','/manifest.webmanifest'];
self.addEventListener('install',e=>e.waitUntil(caches.open(VERSION).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('playroom-shell-')&&k!==VERSION).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('message',e=>{if(e.data?.type==='DELETE_GAME_CACHE')caches.delete('playroom-game-'+e.data.id)});
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url);if(u.origin!==location.origin||e.request.method!=='GET')return;
 if(u.pathname.startsWith('/games/')){
   const id=u.pathname.split('/')[2],cacheName='playroom-game-'+id;
   e.respondWith(caches.open(cacheName).then(async cache=>{
     const hit=await cache.match(e.request);if(hit)return hit;
     try{const r=await fetch(e.request);if(r.ok)await cache.put(e.request,r.clone());return r}
     catch(err){return new Response('Bu o‘yin hali offline uchun yuklanmagan. Internetga ulanib o‘yinni bir marta oching.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}})}
   }));return;
 }
 if(SHELL.includes(u.pathname)||u.pathname==='/')e.respondWith(caches.match(e.request).then(hit=>hit||fetch(e.request)));
});
