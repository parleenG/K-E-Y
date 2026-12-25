import test from 'node:test';
import assert from 'node:assert/strict';
import {objectivePlanPrompt,parseObjectivePlan} from '../src/workers/objective-planner.js';

test('objective planner prompt requires a bounded DAG and capability vocabulary',()=>{
 const prompt=objectivePlanPrompt('Build a research report.',{project:{name:'K.E.Y context fixture'}});
 assert.match(prompt,/dependency-aware execution DAG/);
 assert.match(prompt,/ONLY valid JSON/);
 assert.match(prompt,/24 tasks/);
 assert.match(prompt,/K.E.Y context fixture/);
});

test('parses a valid plan and preserves independent branches',()=>{
 const plan=parseObjectivePlan(JSON.stringify({version:1,tasks:[
  {key:'research_a',title:'Research A',instructions:'Collect primary sources.',dependsOn:[],requiredCapabilities:['research','web_search'],complexity:'high'},
  {key:'research_b',title:'Research B',instructions:'Collect secondary sources.',dependsOn:[],requiredCapabilities:['research'],complexity:'medium'},
  {key:'synthesis',title:'Synthesize',instructions:'Combine both research outputs.',dependsOn:['research_a','research_b'],requiredCapabilities:['synthesis'],complexity:'high'},
  {key:'final_synthesis',title:'Final deliverable',instructions:'Produce the complete final deliverable.',dependsOn:['synthesis'],requiredCapabilities:['synthesis'],complexity:'high'}
 ]}));
 assert.equal(plan.tasks.length,4);
 assert.deepEqual(plan.tasks[2].dependsOn,['research_a','research_b']);
 assert.equal(plan.tasks[3].key,'final_synthesis');
});

test('accepts fenced JSON but rejects cycles, unknown dependencies and unsupported capabilities',()=>{
 const valid='\x60\x60\x60json\n'+JSON.stringify({version:1,tasks:[{key:'one',title:'One',instructions:'Do work.',dependsOn:[],requiredCapabilities:['analysis']},{key:'final_synthesis',title:'Final',instructions:'Deliver result.',dependsOn:['one'],requiredCapabilities:['synthesis']}]})+'\n\x60\x60\x60';
 assert.equal(parseObjectivePlan(valid).tasks.length,1);
 for(const tasks of [
  [{key:'a',title:'A',instructions:'A',dependsOn:['b']},{key:'b',title:'B',instructions:'B',dependsOn:['a']}],
  [{key:'a',title:'A',instructions:'A',dependsOn:['missing']}],
  [{key:'a',title:'A',instructions:'A',dependsOn:[],requiredCapabilities:['shell_exec']}]
 ]) assert.throws(()=>parseObjectivePlan(JSON.stringify({version:1,tasks})));
});

test('rejects malformed and oversized plans',()=>{
 assert.throws(()=>parseObjectivePlan('not json'),{code:'PLAN_INVALID_JSON'});
 assert.throws(()=>parseObjectivePlan(JSON.stringify({version:1,tasks:[]})),{code:'PLAN_INVALID_SHAPE'});
 assert.throws(()=>parseObjectivePlan(JSON.stringify({version:1,tasks:[{key:'one',title:'One',instructions:'Do work.',dependsOn:[]}]})),{code:'PLAN_MISSING_SYNTHESIS'});
 assert.throws(()=>parseObjectivePlan(JSON.stringify({version:1,tasks:[{key:'__objective_plan__',title:'Planner',instructions:'Do work.',dependsOn:[]},{key:'final_synthesis',title:'Final',instructions:'Deliver.',dependsOn:['__objective_plan__']}]})),{code:'PLAN_INVALID_KEY'});
 assert.throws(()=>parseObjectivePlan(JSON.stringify({version:1,tasks:[{key:'one',title:'One',instructions:'Do work.',dependsOn:'bad'},{key:'final_synthesis',title:'Final',instructions:'Deliver.',dependsOn:['one']}]})),{code:'PLAN_INVALID_DEPENDENCY'});
});
