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
  assert.deepEqual(included[0].sources.map((source)=>source.task_key),['research_a','research_b']);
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

test('context compiler preserves memory authority and source provenance',()=>{
  const result=compileDependencyContext({
    taskTitle:'Continue authentication work',
    dependencyResults:[{
      task_key:'memory_123',
      title:'JWT decision',
      output:'Refresh tokens rotate on every use.',
      source_type:'agent_handoff',
      authority:'agent_generated',
      verification_status:'unverified',
      source_run_id:'run-123',
      source_task_id:'task-456'
    }]
  });
  const [entry]=JSON.parse(result.text);
  assert.equal(entry.source_type,'agent_handoff');
  assert.equal(entry.authority,'agent_generated');
  assert.equal(entry.verification_status,'unverified');
  assert.equal(entry.sources[0].source_run_id,'run-123');
  assert.equal(entry.sources[0].source_task_id,'task-456');
});

test('context compiler does not deduplicate case-sensitive code differences',()=>{
  const result=compileDependencyContext({
    dependencyResults:[
      {task_key:'lower',title:'Lowercase variable',output:'const token = "value";'},
      {task_key:'upper',title:'Uppercase variable',output:'const Token = "value";'}
    ]
  });
  assert.equal(JSON.parse(result.text).length,2);
});

test('context compiler ranks Unicode task terms',()=>{
  const result=compileDependencyContext({
    taskTitle:'Review Sitzung security',
    dependencyResults:[
      {task_key:'layout',title:'Page layout',output:'Sidebar spacing and responsive cards.'},
      {task_key:'session',title:'Session handling',output:'Sitzung token rotation and revocation checks.'}
    ]
  });
  assert.equal(JSON.parse(result.text)[0].task_key,'session');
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


test('context compiler prioritizes working and episodic memory tiers within the same budget',()=>{
  const result=compileDependencyContext({
    taskTitle:'Authentication refresh token review',
    dependencyResults:[
      {task_key:'project_policy',title:'Project policy',output:'A project preference relevant to refresh tokens.',memory_tier:'project'},
      {task_key:'episode',title:'Prior run finding',output:'A prior execution found a refresh-token edge case.',memory_tier:'episodic'},
      {task_key:'working',title:'Current run result',output:'The current run verified the refresh-token rotation path.',memory_tier:'working'}
    ],
    maxTokens:512
  });
  const included=JSON.parse(result.text);
  assert.deepEqual(included.map(item=>item.task_key),['working','episode','project_policy']);
  assert.equal(included[0].memory_tier,'working');
});
