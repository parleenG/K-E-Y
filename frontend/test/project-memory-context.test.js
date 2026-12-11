import test from 'node:test';
import assert from 'node:assert/strict';
import { selectRelevantProjectMemories } from '../src/lib/project-memory-context.js';

test('selects task-relevant project memories before unrelated recent entries',()=>{
  const result=selectRelevantProjectMemories([
    {id:'unrelated',category:'discovery',title:'Color palette',summary:'Use muted greens and rounded buttons.'},
    {id:'relevant',category:'decision',title:'Tenant isolation decision',summary:'Every database query must enforce workspace tenant isolation and membership checks.'},
    {id:'duplicate',category:'decision',title:'Repeated note',summary:'Every database query must enforce workspace tenant isolation and membership checks.'}
  ],{objective:'Improve workspace tenant isolation',taskTitle:'Review database authorization'});
  assert.equal(result.items.length,1);
  assert.equal(result.items[0].id,'relevant');
  assert.equal(result.selectionStrategy,'keyword_relevance');
  assert.ok(result.estimatedTokens>0);
  assert.equal(result.estimatedTokens,Math.ceil(result.characterCount/4));
});

test('uses one recent fallback when no keyword match exists and obeys the character budget',()=>{
  const result=selectRelevantProjectMemories([
    {id:'first',title:'Project note',summary:'A'.repeat(2000),source:'Manual note'},
    {id:'second',title:'Other note',summary:'B'.repeat(2000),source:'Manual note'}
  ],{objective:'Completely unrelated task words',maxItems:4,maxChars:500});
  assert.equal(result.items.length,1);
  assert.equal(result.selectionStrategy,'recent_fallback');
  assert.ok(result.characterCount<=500);
  assert.ok(result.items[0].summary.length<2000);
});
