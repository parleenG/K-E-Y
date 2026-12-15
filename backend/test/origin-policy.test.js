import test from 'node:test';
import assert from 'node:assert/strict';
import { createAllowedOrigins, isAllowedOrigin } from '../src/security/origin-policy.js';

test('origin policy accepts only configured canonical web origins', () => {
  const allowed = createAllowedOrigins('https://app.key.example');
  assert.equal(isAllowedOrigin('https://app.key.example', allowed, true), true);
  assert.equal(isAllowedOrigin('https://evil.example', allowed, true), false);
  assert.equal(isAllowedOrigin('https://app.key.example.attacker.test', allowed, true), false);
  assert.equal(isAllowedOrigin('null', allowed, true), false);
});

test('origin policy rejects absent origins in production and permits them in development', () => {
  const allowed = createAllowedOrigins('http://localhost:5173', false);
  assert.equal(isAllowedOrigin(undefined, allowed, true), false);
  assert.equal(isAllowedOrigin(undefined, allowed, false), true);
  assert.equal(isAllowedOrigin('http://localhost:5173', allowed, false), true);
});

test('origin policy supports comma-separated configured origins without accepting malformed values', () => {
  const allowed = createAllowedOrigins('https://app.key.example, https://preview.key.example, javascript:alert(1)');
  assert.equal(allowed.size, 2);
  assert.equal(isAllowedOrigin('https://preview.key.example', allowed, true), true);
  assert.equal(isAllowedOrigin('javascript:alert(1)', allowed, true), false);
});
