import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const source = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
test('account UI calls the implemented KEY auth endpoints', () => {
  assert.match(source, /\/api\/v1\/auth\/login/);
  assert.match(source, /\/api\/v1\/auth\/register/);
  assert.match(source, /\/api\/v1\/auth\/logout/);
  assert.match(source, /\/api\/v1\/auth\/me/);
  assert.doesNotMatch(source, /\/api\/auth\/sign-(?:in|up|out)/);
});
test('registration keeps the current age gate and sends date of birth for server validation', () => {
  assert.match(source, /dateOfBirth/);
  assert.match(source, /confirmed18Plus/);
});

test('account dialog exposes only supported sign-in methods and truthful service states', () => {
  assert.doesNotMatch(source, /\/api\/auth\/(?:forget-password|two-factor\/enable|email-otp\/send)/);
  assert.match(source, /Email verification and password recovery are not configured yet; account recovery is unavailable in this beta/);
  assert.match(source, /Two-factor setup is unavailable because this server does not provide a 2FA endpoint/);
  assert.match(source, /minLength=\{12\}/);
  assert.match(source, /if \(!response\.ok\) throw new Error\('The server did not revoke this session/);
  assert.match(source, /You remain signed in/);
  assert.doesNotMatch(source, /ageAttested18Plus: true/);
  assert.match(source, /if \(!data\.user\) throw new Error\('Authentication succeeded without returning an account profile/);
  assert.match(source, /<label className="block text-slate-300 mb-1">Email\s*<input/);
  assert.match(source, /aria-label="Accept the Terms and Privacy Policy"/);
});

test('registration sends explicit versioned Terms and Privacy acceptance to the server', () => {
  assert.match(source, /termsAccepted:\s*acceptedLegal/);
  assert.match(source, /termsVersion:\s*'2026\.1\.0'/);
  assert.match(source, /18\+ Attested/);
  assert.doesNotMatch(source, /18\+ Verified/);
});
