import test from 'node:test';
import assert from 'node:assert/strict';
import { detectMemoryConflicts, normalizeMemoryCandidate, rankMemoryCandidates } from '../src/workers/memory-intelligence.js';

test('memory candidates preserve tier, authority and verification provenance',()=>{
  const item=normalizeMemoryCandidate({
    id:'m1',scope:'task',source_type:'run_episode',content:'Refresh tokens rotate on use.',
    metadata:{title:'Authentication decision',authority:'agent_generated',verificationStatus:'unverified',runId:'r1',taskId:'t1'}
  });
  assert.equal(item.tier,'episodic');
  assert.equal(item.authority,'agent_generated');
  assert.equal(item.verificationStatus,'unverified');
  assert.equal(item.sourceRunId,'r1');
  assert.equal(item.sourceTaskId,'t1');
});

test('working memory outranks episodic and project memory when relevance is similar',()=>{
  const ranked=rankMemoryCandidates({query:'authentication refresh token',items:[
    {id:'p',scope:'project',content:'Project policy documents refresh-token rotation.',metadata:{title:'Auth policy',authority:'user_curated',verificationStatus:'verified'}},
    {id:'e',scope:'task',source_type:'run_episode',content:'Prior execution identified a refresh-token edge case.',metadata:{title:'Auth policy',authority:'agent_generated'}},
    {id:'w',scope:'task',memory_tier:'working',content:'Current run verified the refresh-token rotation path.',title:'Auth policy'}
  ]});
  assert.deepEqual(ranked.map(item=>item.id),['w','e','p']);
});

test('ranker deduplicates exact content while retaining source references',()=>{
  const ranked=rankMemoryCandidates({items:[
    {id:'one',scope:'project',content:'Same reusable fact.'},
    {id:'two',scope:'task',content:'Same reusable fact.'}
  ]});
  assert.equal(ranked.length,1);
  assert.equal(ranked[0].id,'two');
  assert.deepEqual(ranked[0].alsoFoundIn,['one']);
});

test('conflicting memories remain visible as unresolved instead of silently choosing one',()=>{
  const conflicts=detectMemoryConflicts([
    {id:'a',factKey:'token-rotation',content:'Rotate on every use.'},
    {id:'b',factKey:'token-rotation',content:'Rotate only after 24 hours.'},
    {id:'c',factKey:'other',content:'Unrelated.'}
  ]);
  assert.equal(conflicts.length,1);
  assert.equal(conflicts[0].factKey,'token-rotation');
  assert.equal(conflicts[0].unresolved,true);
  assert.equal(conflicts[0].variants.length,2);
});

test('malformed and empty memory candidates are ignored',()=>{
  assert.equal(normalizeMemoryCandidate(null),null);
  assert.deepEqual(rankMemoryCandidates({items:[null,{},'bad']}),[]);
});
