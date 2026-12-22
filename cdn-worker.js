// Cloudflare Worker: R2 dagi fayllarni (o'yin .html va rasmlar) CDN orqali beradi.
// Bindings: R2 bucket -> o'zgaruvchi nomi: BUCKET
export default {
  async fetch(request, env, ctx) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405 });
    }
    const key = decodeURIComponent(new URL(request.url).pathname.slice(1));
    if (!key) return new Response('Indecwo CDN');

    const cache = caches.default;
    const cached = await cache.match(request);
    if (cached) return cached;

    const obj = await env.BUCKET.get(key);
    if (!obj) return new Response('Not found', { status: 404 });

    const headers = new Headers();
    obj.writeHttpMetadata(headers);
    headers.set('etag', obj.httpEtag);
    // Fayl nomi har yuklashda yangi bo'ladi, shuning uchun uzoq keshlash xavfsiz
    headers.set('Cache-Control', 'public, max-age=31536000, immutable');
    headers.set('Access-Control-Allow-Origin', '*');

    const response = new Response(request.method === 'HEAD' ? null : obj.body, { headers });
    if (request.method === 'GET') ctx.waitUntil(cache.put(request, response.clone()));
    return response;
  }
};
