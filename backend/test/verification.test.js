import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyExecutionIntegrity} from '../src/workers/verification.js';

test('execution verification passes when every task has output and completed dependencies',()=>{
  const result=verifyExecutionIntegrity({
    tasks:[
      {id:'a',task_key:'research',status:'completed',attempt_count:1,result:{text:'Evidence found.'}},
      {id:'b',task_key:'synthesis',status:'completed',attempt_count:1,result:{text:'Final answer.'}}
    ],
    dependencies:[{task_id:'b',depends_on_task_id:'a',parent_status:'completed'}]
  });
  assert.equal(result.passed,true);
  assert.equal(result.verified,false);
  assert.equal(result.verificationStatus,'execution_checks_passed');
  assert.equal(result.contentAccuracyVerified,false);
});

test('execution verification fails when a task has no usable output',()=>{
  const result=verifyExecutionIntegrity({tasks:[{id:'a',task_key:'empty',status:'completed',result:{text:'  '}}]});
  assert.equal(result.passed,false);
  assert.equal(result.verificationStatus,'execution_checks_failed');
  assert.equal(result.checks.find(check=>check.name==='all_task_outputs_present').passed,false);
});

test('execution verification fails for incomplete tasks or incomplete dependencies',()=>{
  const result=verifyExecutionIntegrity({
    tasks:[
      {id:'a',task_key:'parent',status:'completed',result:{text:'Done'}},
      {id:'b',task_key:'child',status:'running',result:{text:'Partial'}}
    ],
    dependencies:[{task_id:'b',depends_on_task_id:'a',parent_status:'failed'}]
  });
  assert.equal(result.passed,false);
  assert.equal(result.checks.find(check=>check.name==='all_tasks_completed').passed,false);
  assert.equal(result.checks.find(check=>check.name==='dependencies_completed').passed,false);
});

test('execution verification rejects an empty run',()=>{
  const result=verifyExecutionIntegrity();
  assert.equal(result.passed,false);
  assert.equal(result.checks.find(check=>check.name==='tasks_present').passed,false);
});
