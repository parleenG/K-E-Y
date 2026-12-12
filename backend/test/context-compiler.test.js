import test from 'node:test';
import assert from 'node:assert/strict';
import { compileDependencyContext } from '../src/workers/context-compiler.js';

test('context compiler ranks task-relevant dependencies first',()=>{
  const result=compileDependencyContext({
    taskTitle:'Review authentication security',
    taskInstructions:'Find session and JWT vulnerabilities.',
    dependencyResults:[
      {task_key:'design',title:'UI design',output:'The page uses a sidebar and cards.'},
      {task_key:'auth',title:'Authentication findings',output:'The API uses JWT sessions and has refresh-token rotation.'}
    ],
    maxTokens:512
  });
  const included=JSON.parse(result.text);
  assert.equal(included[0].task_key,'auth');
  assert.equal(result.includedCount,2);
});

test('context compiler deduplicates repeated dependency output while retaining provenance',()=>{
  const result=compileDependencyContext({
    taskTitle:'Synthesize findings',
    dependencyResults:[
      {task_key:'research_a',title:'Research A',output:'Same verified finding.'},
      {task_key:'research_b',title:'Research B',output:'Same verified finding.'}
    ]
  });
  const included=JSON.parse(result.text);
  assert.equal(included.length,1);
  assert.equal(included[0].sources.length,2);
});

test('context compiler enforces its estimated token budget and marks partial outputs',()=>{
  const result=compileDependencyContext({
    taskTitle:'Summarize evidence',
    dependencyResults:[
      {task_key:'large',title:'Large source',output:'A'.repeat(50000)},
      {task_key:'small',title:'Small source',output:'A concise relevant finding.'}
    ],
    maxTokens:256
  });
  const included=JSON.parse(result.text);
  assert.ok(result.estimatedTokens<=result.budgetTokens);
  assert.ok(included.length>=1);
  assert.ok(result.truncatedCount>=1||result.omittedCount>=1);
  assert.ok(included.every(item=>typeof item.partial==='boolean'));
});

test('context compiler handles empty and malformed inputs safely',()=>{
  const result=compileDependencyContext({dependencyResults:[null,{},'bad']});
  assert.deepEqual(JSON.parse(result.text),[]);
  assert.equal(result.includedCount,0);
  assert.equal(result.omittedCount,3);
});

test('context compiler clamps unreasonable token budgets',()=>{
  const result=compileDependencyContext({dependencyResults:[],maxTokens:999999});
  assert.equal(result.budgetTokens,12000);
});
