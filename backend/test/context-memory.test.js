import test from 'node:test';
import assert from 'node:assert/strict';
import { extractAgentHandoff, isSafeProjectHandoff } from '../src/workers/context-memory.js';

test('agent handoff is extracted from visible task output',()=>{
  const result=extractAgentHandoff('Implementation completed.\n<KEY_HANDOFF>Added refresh-token validation. Open question: revocation behavior.</KEY_HANDOFF>');
  assert.equal(result.text,'Implementation completed.');
  assert.match(result.handoff,/refresh-token validation/);
});

test('handoff parser keeps ordinary provider output unchanged when no marker exists',()=>{
  const result=extractAgentHandoff('A normal provider response.');
  assert.equal(result.text,'A normal provider response.');
  assert.equal(result.handoff,null);
});

test('handoff parser ignores empty and NONE handoffs',()=>{
  assert.equal(extractAgentHandoff('<KEY_HANDOFF>NONE</KEY_HANDOFF>').handoff,null);
  assert.equal(extractAgentHandoff('<KEY_HANDOFF>   </KEY_HANDOFF>').handoff,null);
});

test('handoffs containing credential-like strings are never accepted for memory',()=>{
  assert.equal(isSafeProjectHandoff('Use this key sk-abcdefghijklmnopqrstuvwxyz123456'),false);
  assert.equal(extractAgentHandoff('<KEY_HANDOFF>Bearer abcdefghijklmnopqrstuvwxyz123456</KEY_HANDOFF>').handoff,null);
});

test('handoff content is bounded before it can be persisted',()=>{
  const result=extractAgentHandoff('<KEY_HANDOFF>'+'Reusable fact '.repeat(200)+'</KEY_HANDOFF>');
  assert.ok(result.handoff.length<=1200);
  assert.equal(isSafeProjectHandoff(result.handoff),true);
});
