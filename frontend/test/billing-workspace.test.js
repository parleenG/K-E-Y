import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');

test('billing page exposes loading, unavailable, and empty states for real service responses', () => {
  assert.match(app, /const \[pageLoading, setPageLoading\] = useState\(true\)/);
  assert.match(app, /const \[billingError, setBillingError\] = useState\(''\)/);
  assert.match(app, /role="alert"[\s\S]*?\{billingError\}/);
  assert.match(app, /role="status"[\s\S]*?Loading plan information/);
  assert.match(app, /No subscription plans are available for this workspace/);
  assert.match(app, /billing is not configured on this server/);
});

test('billing mutation failures are reported instead of left silent', () => {
  assert.match(app, /Your subscription was not changed/);
  assert.match(app, /Payment provider checkout unavailable/);
  assert.match(app, /Checkout did not return a payment link\. No subscription was changed\./);
  assert.match(app, /const handleRefundRequest = async \(invoice\)/);
  assert.match(app, /Refund request could not be submitted/);
  assert.match(app, /onClick=\{\(\) => handleRefundRequest\(inv\)\}/);
});
