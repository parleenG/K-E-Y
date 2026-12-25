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

test('registration surfaces safe server validation errors instead of masking them as password failures', () => {
  assert.match(source, /const serverMessage = typeof data\?\.error\?\.message === 'string' \? data\.error\.message : ''/);
  assert.match(source, /setErrorMsg\(serverMessage \|\| fallbackMessage\)/);
});
