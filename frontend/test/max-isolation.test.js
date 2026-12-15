import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
const activeStyles = readFileSync(new URL('../src/app-shell-polish.css', import.meta.url), 'utf8');
const server = readFileSync(new URL('../../backend/src/server.js', import.meta.url), 'utf8');
const rootPackage = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
const backendPackage = JSON.parse(readFileSync(new URL('../../backend/package.json', import.meta.url), 'utf8'));
const environment = readFileSync(new URL('../../.env.example', import.meta.url), 'utf8');

test('MAX companion is not imported or mounted by the active K.E.Y frontend', () => {
  assert.doesNotMatch(app, /MaxCompanion|MAX companion when managed inference|MAX uses K\.E\.Y-managed inference/);
  assert.doesNotMatch(activeStyles, /\.max-panel|\.max-companion/);
});

test('MAX chat and inference are not registered or checked by the active K.E.Y API', () => {
  assert.doesNotMatch(server, /max-chat|\/api\/v1\/max/);
  assert.doesNotMatch(backendPackage.scripts.check, /max-chat|src\/max/);
});

test('K.E.Y dependencies and environment do not include MAX-only runtime services', () => {
  for (const name of ['@react-three/drei', '@react-three/fiber', '@types/three', 'three']) {
    assert.equal(rootPackage.dependencies?.[name], undefined);
    assert.equal(rootPackage.devDependencies?.[name], undefined);
  }
  assert.doesNotMatch(environment, /KEY_MAX_INFERENCE/);
});
