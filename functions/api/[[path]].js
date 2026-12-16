function apiOrigin(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value);
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) return null;
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export async function onRequest({ request, env }) {
  const origin = apiOrigin(env?.KEY_API_ORIGIN);
  if (!origin) {
    return Response.json(
      { error: { code: 'API_ORIGIN_NOT_CONFIGURED', message: 'The API service is not configured.' } },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const incoming = new URL(request.url);
  const target = new URL(origin);
  target.pathname = incoming.pathname;
  target.search = incoming.search;

  // Reuse the incoming request so cookies, Origin, methods, headers and streamed
  // bodies are forwarded. Returning the upstream response directly preserves
  // Set-Cookie and streaming responses such as run-event SSE.
  return fetch(new Request(target.toString(), request));
}
