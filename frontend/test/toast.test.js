import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { normalizeToast, DEFAULT_TOAST_DURATION, MAX_TOAST_DURATION } from '../src/lib/toast.js';

test('normalizes supported toast types and trims messages', () => {
  assert.deepEqual(normalizeToast('  Saved  ', 'success'), {
    message: 'Saved',
    type: 'success',
    duration: DEFAULT_TOAST_DURATION
  });
});

test('uses a safe fallback for empty messages and unknown types', () => {
  assert.deepEqual(normalizeToast('  ', 'critical'), {
    message: 'Something went wrong.',
    type: 'info',
    duration: DEFAULT_TOAST_DURATION
  });
});

test('keeps persistent notifications dismissible and bounds automatic duration', () => {
  assert.equal(normalizeToast('Working', 'info', 0).duration, 0);
  assert.equal(normalizeToast('Long', 'info', 60000).duration, MAX_TOAST_DURATION);
  assert.equal(normalizeToast('Invalid', 'info', Number.NaN).duration, DEFAULT_TOAST_DURATION);
});

test('mounts one notification provider and routes app feedback through its hook', async () => {
  const entry = await readFile(new URL('../src/main.jsx', import.meta.url), 'utf8');
  const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
  assert.ok(entry.includes('<ToastProvider>') && entry.includes('<App />'));
  assert.ok(app.includes('useToast'));
  assert.ok(app.includes('addToast: showToast'));
  assert.equal(app.includes('const [toast, setToast]'), false);
  assert.equal(app.includes('<ToastProvider>'), false);
});

test('toast UI exposes accessible status, dismissal, cleanup, and notice-safe positioning', async () => {
  const source = await readFile(new URL('../src/context/ToastContext.jsx', import.meta.url), 'utf8');
  const styles = await readFile(new URL('../src/index.css', import.meta.url), 'utf8');
  assert.ok(source.includes("role={toast.type === 'error' ? 'alert' : 'status'}"));
  assert.ok(source.includes('aria-label="Dismiss notification"'));
  assert.ok(source.includes('clearTimeout'));
  assert.ok(source.includes('key-toast-viewport'));
  assert.ok(source.includes('w-auto') && source.includes('sm:w-96'));
  assert.ok(styles.includes(':has(.key-cookie-notice) .key-toast-viewport'));
});
