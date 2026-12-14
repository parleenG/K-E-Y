import test from 'node:test';
import assert from 'node:assert/strict';
import { createAllowedOrigins, isAllowedOrigin, normalizeOrigin } from './origin-policy.js';

test('normalizes configured origins and accepts the local Vite hosts', () => {
  const allowed = createAllowedOrigins('https://app.example.com, https://admin.example.com/path');
  assert.equal(allowed.has('https://app.example.com'), true);
  assert.equal(allowed.has('https://admin.example.com'), true);
  assert.equal(isAllowedOrigin('http://localhost:5173', allowed, false), true);
  assert.equal(isAllowedOrigin('http://127.0.0.1:5173', allowed, false), true);
});

test('rejects unconfigured remote origins', () => {
  const allowed = createAllowedOrigins('https://app.example.com');
  assert.equal(isAllowedOrigin('https://attacker.example', allowed, false), false);
});

test('does not grant development loopback exceptions in production', () => {
  const allowed = createAllowedOrigins('https://app.example.com', true);
  assert.equal(isAllowedOrigin('http://localhost:5173', allowed, true), false);
  assert.equal(isAllowedOrigin('https://app.example.com', allowed, true), true);
});

test('rejects malformed origins and handles missing origins according to environment', () => {
  const allowed = createAllowedOrigins('https://app.example.com');
  assert.equal(normalizeOrigin('not a URL'), null);
  assert.equal(isAllowedOrigin('not a URL', allowed, false), false);
  assert.equal(isAllowedOrigin(undefined, allowed, false), true);
  assert.equal(isAllowedOrigin(undefined, allowed, true), false);
});
