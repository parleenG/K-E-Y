import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
const companion = readFileSync(new URL('../src/components/max/MaxCompanion.jsx', import.meta.url), 'utf8');
const character = readFileSync(new URL('../src/components/max/Max3DCharacter.jsx', import.meta.url), 'utf8');
const styles = readFileSync(new URL('../src/components/max/max-companion.css', import.meta.url), 'utf8');

test('MAX is mounted inside the authenticated K.E.Y. application and receives real navigation', () => {
  assert.match(app, /<MaxCompanion[\s\S]*?onNavigate=\{\(tab\) => \{ setActiveTab\(tab\); setMobileNavOpen\(false\); \}\}/);
  assert.match(app, /onSubmitObjective=\{handleSubmitObjective\}/);
  assert.match(app, /canOrchestrate=\{Boolean\(backendOnline && authUser\?\.id\)\}/);
});

test('MAX routes build objectives through the real Orchestrator and confirms only a successful result', () => {
  assert.match(companion, /onSubmitObjective\(\{ objective: content, attachments: \[\], buildId: null \}\)/);
  assert.match(companion, /if \(submitted !== true\)/);
  assert.match(app, /return true;/);
  assert.match(app, /return false;/);
});

test('MAX keeps general conversation on its authenticated managed chat endpoint', () => {
  assert.match(companion, /fetch\('\/api\/v1\/max\/chat'/);
  assert.match(companion, /credentials: 'include'/);
});

test('the full-body glass character remains visible in the companion panel', () => {
  assert.match(companion, /max-panel__hero/);
  assert.match(companion, /<Max3DCharacter size=\{150\}/);
  assert.match(character, /MeshTransmissionMaterial/);
  assert.match(character, /transmission=\{0\.72\}/);
  assert.match(character, /mouthOpen/);
});

test('the glass character stage has dedicated narrow and short-screen layouts', () => {
  assert.match(styles, /@media\(max-width:560px\)/);
  assert.match(styles, /@media\(max-width:380px\)/);
  assert.match(styles, /@media\(max-height:640px\) and \(max-width:760px\)/);
  assert.match(styles, /env\(safe-area-inset-bottom\)/);
});


test('MAX 3D renderer is deferred until the companion is opened', () => {
  assert.match(companion, /lazy\(\(\) => import\('\.\/Max3DCharacter\.jsx'\)/);
  assert.match(companion, /const \[characterRequested, setCharacterRequested\] = useState\(false\)/);
  assert.match(companion, /setCharacterRequested\(true\); setOpen\(true\)/);
  assert.match(companion, /\{characterRequested \? <Suspense fallback=\{<MaxCharacterFallback \/>\}>/);
  assert.match(companion, /<Suspense fallback=\{<MaxCharacterFallback \/>\}>/);
  assert.equal((companion.match(/<Max3DCharacter size=/g) || []).length, 2);
});


test('MAX has no paid add-on, upgrade prompt or subscription gate', () => {
  assert.doesNotMatch(companion, /MAX Pro|planned add-on|checkout|subscription verification/);
  assert.match(companion, /MAX Free/);
});
