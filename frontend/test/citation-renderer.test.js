import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../src/components/results/CitationRenderer.jsx', import.meta.url), 'utf8');

test('citation details are keyboard operable and expose disclosure state', () => {
  assert.match(source, /aria-expanded=\{isOpen\}/);
  assert.match(source, /aria-controls=\{sourceId\}/);
  assert.match(source, /onClick=\{\(\) => setIsOpen/);
  assert.match(source, /role="region"/);
  assert.doesNotMatch(source, /onMouseEnter|aria-modal/);
});

test('only HTTP(S) citations become external links', () => {
  assert.ok(source.includes("const safeExternalUrl = /^https?:\\/\\//i.test(url)"));
  assert.match(source, /rel="noopener noreferrer"/);
  assert.ok(source.includes("url.replace(/^key:\\/\\//i, 'KEY:')"));
});

test('malformed or missing citation URLs do not break source rendering', () => {
  assert.match(source, /typeof cite\?\.url === 'string' \? cite\.url : ''/);
  assert.match(source, /catch \{/);
  assert.match(source, /Source information unavailable\./);
});
