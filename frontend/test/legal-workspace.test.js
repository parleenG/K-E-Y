import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
const start = app.indexOf('function LegalAndComplianceWorkspace');
const end = app.indexOf('\nfunction BillingAndPlansWorkspace', start);
const legal = app.slice(start, end);

test('consent controls update displayed state only after the consent save succeeds', () => {
  assert.match(legal, /if \(!res\.ok\) throw new Error/);
  assert.match(legal, /handleSaveConsent\('marketing_communications',[\s\S]*?if \(saved\) setMarketingOptIn\(next\)/);
  assert.match(legal, /handleSaveConsent\('optional_telemetry',[\s\S]*?if \(saved\) setAnalyticsOptIn\(next\)/);
  assert.match(legal, /aria-pressed=\{marketingOptIn\}/);
  assert.match(legal, /aria-pressed=\{analyticsOptIn\}/);
});

test('policy navigation and policy text use a divider-led master-detail layout', () => {
  assert.match(legal, /divide-y divide-slate-200 border-y border-slate-200 max-h-\[540px\]/);
  assert.match(legal, /max-w-3xl text-sm text-slate-700 whitespace-pre-line leading-7/);
});

test('legal center loads persisted consent history from the account API', () => {
  assert.match(legal, /fetch\('\/api\/v1\/account\/consents'/);
  assert.match(legal, /data\.latest\.marketing_communications/);
  assert.match(legal, /data\.latest\.optional_telemetry/);
});

test('legal center does not claim unpublished policy documents are available', () => {
  assert.match(legal, /Approved Terms and Privacy documents are not published on this server/);
});
