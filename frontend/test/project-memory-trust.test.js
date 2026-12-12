import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');

test('workspace memory hydration preserves source authority and verification provenance', () => {
  assert.match(app, /authority: memory\.authority \|\| 'user_curated'/);
  assert.match(app, /verificationStatus: memory\.verificationStatus \|\| 'user_curated'/);
  assert.match(app, /sourceRunId: memory\.sourceRunId \|\| null/);
  assert.match(app, /sourceTaskId: memory\.sourceTaskId \|\| null/);
});

test('shared memory labels agent-generated notes as unverified instead of presenting them as user decisions', () => {
  assert.match(app, /memory\.authority === 'agent_generated' \? 'Agent-generated' : 'User-curated'/);
  assert.match(app, /memory\.verificationStatus === 'unverified'/);
  assert.match(app, /Unverified/);
  assert.match(app, /memory\.sourceRunId/);
  assert.match(app, /memory\.sourceTaskId/);
});
