import test from 'node:test';
import assert from 'node:assert/strict';
import { isSafeSourcePath, mergeBuildSourceFiles, parseArtifactCodeBlocks } from '../src/lib/build-artifacts.js';

test('parses path-labelled code fences into a project file tree', () => {
  const result = parseArtifactCodeBlocks([
    'Preview:',
    '```html',
    '<!doctype html><html><body>Preview</body></html>',
    '```',
    '```jsx path=src/App.jsx',
    'export default function App() { return <main>KEY</main>; }',
    '```',
    '```css filename="src/styles.css"',
    'body { margin: 0; }',
    '```'
  ].join('\n'));
  assert.equal(result.blocks.length, 3);
  assert.deepEqual(result.sourceFiles.map((file) => file.path), ['src/App.jsx', 'src/styles.css']);
  assert.equal(result.sourceFiles[0].language, 'jsx');
});

test('supports path-first fences and rejects unsafe source paths', () => {
  const result = parseArtifactCodeBlocks([
    '```src/main.js',
    'console.log("KEY");',
    '```',
    '```js path=../secrets.js',
    'nope',
    '```'
  ].join('\n'));
  assert.equal(result.sourceFiles.length, 1);
  assert.equal(result.sourceFiles[0].path, 'src/main.js');
  assert.equal(isSafeSourcePath('../secret'), false);
  assert.equal(isSafeSourcePath('/root/file.js'), false);
  assert.equal(isSafeSourcePath('C:/root/file.js'), false);
  assert.equal(isSafeSourcePath('src\\file.js'), false);
});

test('merges follow-up file changes into the existing project without dropping other files', () => {
  const merged = mergeBuildSourceFiles(
    [
      { path: 'src/App.jsx', content: 'old app' },
      { path: 'src/styles.css', content: 'old styles' }
    ],
    [
      { path: 'src/App.jsx', content: 'updated app' },
      { path: 'src/api.js', content: 'new api' }
    ]
  );
  assert.deepEqual(merged, [
    { path: 'src/App.jsx', content: 'updated app' },
    { path: 'src/styles.css', content: 'old styles' },
    { path: 'src/api.js', content: 'new api' }
  ]);
});
