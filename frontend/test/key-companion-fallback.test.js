import test from 'node:test';
import assert from 'node:assert/strict';
import { getOfflineMaxReply } from '../src/key-companion-fallback.js';

test('MAX offline help explains the K.E.Y. orchestration workflow', () => {
  const reply = getOfflineMaxReply('What is K.E.Y. and how does it work?');
  assert.match(reply, /AI multi-agent orchestration workspace/);
  assert.match(reply, /plans the work/);
});

test('MAX offline help explains BYOK without asking for secrets', () => {
  const reply = getOfflineMaxReply('How do provider connections and BYOK work?');
  assert.match(reply, /bring-your-own-provider access/);
  assert.match(reply, /does not need you to paste provider secrets/);
});

test('MAX offline help keeps the assistant and Orchestrator roles separate', () => {
  const reply = getOfflineMaxReply('What is MAX?');
  assert.match(reply, /separate from the Orchestrator/);
  assert.match(reply, /does not execute builds/);
});

test('MAX offline help accurately explains monitoring and report acknowledgement', () => {
  const reply = getOfflineMaxReply('How does Watchtower monitoring work?');
  assert.match(reply, /recorded workspace metadata and provider signals/);
  assert.match(reply, /exact report/);
});

test('MAX offline help is explicit about privacy and opt-in workspace context', () => {
  const reply = getOfflineMaxReply('What data can MAX access?');
  assert.match(reply, /Workspace-aware MAX Pro chat is opt-in/);
  assert.match(reply, /credentials and generated source/);
});

test('MAX offline help does not invent an answer for unsupported questions', () => {
  assert.equal(getOfflineMaxReply('What is the weather on Mars tomorrow?'), null);
  assert.equal(getOfflineMaxReply('   '), null);
});
