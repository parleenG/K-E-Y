import test from 'node:test';
import assert from 'node:assert/strict';
import { extractAgentHandoff, isSafeProjectHandoff } from '../src/workers/context-memory.js';

const validHandoff = (summary='Reusable finding.') => JSON.stringify({
  version:1,summary,findings:['A verified implementation detail.'],decisions:[],evidence:[],
  constraints:[],artifacts:[],openQuestions:[]
});

test('agent handoff is extracted from visible task output',()=>{
  const result=extractAgentHandoff('Implementation completed.\n<KEY_HANDOFF>'+validHandoff('Added refresh-token validation.')+'</KEY_HANDOFF>');
  assert.equal(result.text,'Implementation completed.');
  assert.match(JSON.parse(result.handoff).summary,/refresh-token validation/);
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
  const secret=validHandoff('Bearer abcdefghijklmnopqrstuvwxyz123456');
  assert.equal(extractAgentHandoff('<KEY_HANDOFF>'+secret+'</KEY_HANDOFF>').handoff,null);
});

test('handoff content is bounded before it can be persisted',()=>{
  const payload={version:1,summary:'Reusable fact',findings:['Reusable fact '.repeat(200)],decisions:[],evidence:[],constraints:[],artifacts:[],openQuestions:[]};
  const result=extractAgentHandoff('<KEY_HANDOFF>'+JSON.stringify(payload)+'</KEY_HANDOFF>');
  assert.ok(result.handoff===null||result.handoff.length<=1200);
  if(result.handoff) assert.equal(isSafeProjectHandoff(result.handoff),true);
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
  const result=extractAgentHandoff('Visible result. <KEY_HANDOFF>'+JSON.stringify(payload)+'</KEY_HANDOFF>');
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

test('unstructured plain-text handoffs are rejected instead of persisted',()=>{
  assert.equal(extractAgentHandoff('<KEY_HANDOFF>Added refresh-token validation.</KEY_HANDOFF>').handoff,null);
  const plainText='Reusable fact '.repeat(30);
  assert.equal(extractAgentHandoff('<KEY_HANDOFF>'+plainText+'</KEY_HANDOFF>').handoff,null);
});

test('malformed JSON, arrays and unsupported versions are rejected',()=>{
  assert.equal(extractAgentHandoff('<KEY_HANDOFF>{"version":1,</KEY_HANDOFF>').handoff,null);
  assert.equal(extractAgentHandoff('<KEY_HANDOFF>[]</KEY_HANDOFF>').handoff,null);
  assert.equal(extractAgentHandoff('<KEY_HANDOFF>'+JSON.stringify({version:2,summary:'Old format'})+'</KEY_HANDOFF>').handoff,null);
});

test('empty structured handoffs are rejected',()=>{
  assert.equal(extractAgentHandoff('<KEY_HANDOFF>'+JSON.stringify({version:1,summary:'',findings:[]})+'</KEY_HANDOFF>').handoff,null);
});

test('structured handoff fields are bounded and secret-bearing contracts are rejected',()=>{
  const large={version:1,summary:'S'.repeat(1000),findings:['F'.repeat(1000)],decisions:[],evidence:[],constraints:[],artifacts:[],openQuestions:[]};
  const result=extractAgentHandoff('<KEY_HANDOFF>'+JSON.stringify(large)+'</KEY_HANDOFF>');
  assert.ok(result.handoff===null||result.handoff.length<=1200);
  const secret={version:1,summary:'Use Bearer abcdefghijklmnopqrstuvwxyz123456',findings:[],decisions:[],evidence:[],constraints:[],artifacts:[],openQuestions:[]};
  assert.equal(extractAgentHandoff('<KEY_HANDOFF>'+JSON.stringify(secret)+'</KEY_HANDOFF>').handoff,null);
});
