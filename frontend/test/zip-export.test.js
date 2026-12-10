import test from 'node:test';
import assert from 'node:assert/strict';
import { createZipBlob } from '../src/lib/zip.js';

test('creates a valid ZIP container with multiple UTF-8 project files', async () => {
  const blob = createZipBlob([
    { path: 'index.html', content: '<h1>KEY</h1>' },
    { path: 'src/App.jsx', content: 'export default function App() {}' },
    { path: 'src/styles.css', content: 'body { margin: 0; }' }
  ]);
  assert.equal(blob.type, 'application/zip');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(bytes.buffer);
  assert.equal(view.getUint32(0, true), 0x04034b50);
  const endOffset = bytes.length - 22;
  assert.equal(view.getUint32(endOffset, true), 0x06054b50);
  assert.equal(view.getUint16(endOffset + 10, true), 3);
});

test('rejects unsafe paths, duplicate paths, and oversized projects', () => {
  assert.throws(() => createZipBlob([{ path: '../secret.txt', content: 'no' }]), /invalid or duplicate/);
  assert.throws(() => createZipBlob([{ path: 'C:/root/file.js', content: 'no' }]), /invalid or duplicate/);
  assert.throws(() => createZipBlob([{ path: 'src\\App.jsx', content: 'no' }]), /invalid or duplicate/);
  assert.throws(() => createZipBlob([
    { path: 'src/App.jsx', content: 'one' },
    { path: 'src/App.jsx', content: 'two' }
  ]), /invalid or duplicate/);
  assert.throws(() => createZipBlob([{ path: 'large.txt', content: 'x'.repeat(2 * 1024 * 1024 + 1) }]), /2 MB/);
});
