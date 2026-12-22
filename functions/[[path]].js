export async function onRequest(context) {
  const path = new URL(context.request.url).pathname;
  if (!(path.startsWith('/api/') || path.startsWith('/games/') || path.startsWith('/covers/'))) {
    return context.next();
  }
  const origin = context.env.API_ORIGIN;
  if (!origin) return new Response('API_ORIGIN is not configured', { status: 500 });
  const incoming = new URL(context.request.url);
  const target = new URL(incoming.pathname + incoming.search, origin);
  const headers = new Headers(context.request.headers);
  headers.set('x-forwarded-host', incoming.host);
  const upstream = await fetch(target.toString(), {
    method: context.request.method, headers,
    body: ['GET','HEAD'].includes(context.request.method) ? undefined : context.request.body,
    redirect: 'manual'
  });
  const responseHeaders = new Headers(upstream.headers);
  responseHeaders.set('Access-Control-Allow-Origin', incoming.origin);
  responseHeaders.set('Access-Control-Allow-Headers', 'Content-Type, X-Telegram-Init-Data');
  responseHeaders.set('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  if (context.request.method === 'OPTIONS') return new Response(null,{status:204,headers:responseHeaders});
  return new Response(upstream.body,{status:upstream.status,headers:responseHeaders});
}
