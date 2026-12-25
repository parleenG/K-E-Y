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


test('structured handoffs normalize to a bounded versioned contract',()=>{
  const payload={
    version:1,
    summary:'Completed the API migration.',
    findings:['The worker now owns DAG planning.'],
    decisions:['Keep provider credentials in ephemeral sessions.'],
    evidence:['backend/src/workers/task-worker.js'],
    constraints:['Do not merge before CI passes.'],
    artifacts:['backend/src/workers/task-worker.js'],
    openQuestions:['Should the next phase add tool approval UX?']
  };
  const result=extractAgentHandoff('Visible result.\\n<KEY_HANDOFF>'+JSON.stringify(payload)+'</KEY_HANDOFF>');
  assert.equal(result.text,'Visible result.');
  const handoff=JSON.parse(result.handoff);
  assert.equal(handoff.version,1);
  assert.equal(handoff.summary,payload.summary);
  assert.deepEqual(handoff.findings,payload.findings);
  assert.deepEqual(handoff.decisions,payload.decisions);
  assert.deepEqual(handoff.evidence,payload.evidence);
  assert.deepEqual(handoff.constraints,payload.constraints);
  assert.deepEqual(handoff.artifacts,payload.artifacts);
  assert.deepEqual(handoff.openQuestions,payload.openQuestions);
  assert.ok(result.handoff.length<=1200);
});

test('structured handoff fields are bounded and secret-bearing contracts are rejected',()=>{
  const large={version:1,summary:'S'.repeat(1000),findings:['F'.repeat(1000)],decisions:[],evidence:[],constraints:[],artifacts:[],openQuestions:[]};
  const result=extractAgentHandoff('<KEY_HANDOFF>'+JSON.stringify(large)+'</KEY_HANDOFF>');
  assert.ok(result.handoff===null||result.handoff.length<=1200);
  const secret={version:1,summary:'Use Bearer abcdefghijklmnopqrstuvwxyz123456',findings:[],decisions:[],evidence:[],constraints:[],artifacts:[],openQuestions:[]};
  assert.equal(extractAgentHandoff('<KEY_HANDOFF>'+JSON.stringify(secret)+'</KEY_HANDOFF>').handoff,null);
});
