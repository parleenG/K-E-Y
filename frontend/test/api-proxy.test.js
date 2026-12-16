import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequest } from '../../functions/api/[[path]].js';

test('API proxy fails closed when its upstream is missing or unsafe', async () => {
  const request = new Request('https://key.pages.dev/api/v1/health');
  const missing = await onRequest({ request, env: {} });
  assert.equal(missing.status, 503);
  assert.equal((await missing.json()).error.code, 'API_ORIGIN_NOT_CONFIGURED');

  const insecure = await onRequest({ request, env: { KEY_API_ORIGIN: 'http://api.example.com' } });
  assert.equal(insecure.status, 503);
});

test('API proxy preserves API path, query, method, cookies, Origin and upstream response', async () => {
  const originalFetch = globalThis.fetch;
  let forwarded;
  globalThis.fetch = async (request) => {
    forwarded = request;
    return new Response('upstream-ok', {
      status: 200,
      headers: { 'content-type': 'text/plain', 'set-cookie': 'key_session=opaque; HttpOnly; Secure; Path=/; SameSite=Lax' }
    });
  };

  try {
    const request = new Request('https://key.pages.dev/api/v1/auth/login?source=web', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: 'key_session=existing',
        origin: 'https://key.pages.dev'
      },
      body: JSON.stringify({ email: 'user@example.invalid', password: 'not-a-real-password' })
    });
    const response = await onRequest({
      request,
      env: { KEY_API_ORIGIN: 'https://key-api.onrender.com' }
    });

    assert.equal(forwarded.url, 'https://key-api.onrender.com/api/v1/auth/login?source=web');
    assert.equal(forwarded.method, 'POST');
    assert.equal(forwarded.headers.get('cookie'), 'key_session=existing');
    assert.equal(forwarded.headers.get('origin'), 'https://key.pages.dev');
    assert.deepEqual(await forwarded.json(), { email: 'user@example.invalid', password: 'not-a-real-password' });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('set-cookie'), /HttpOnly/);
    assert.equal(await response.text(), 'upstream-ok');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
