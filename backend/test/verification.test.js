import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyRunEvidence } from '../src/workers/verification.js';

test('deterministic verification checks task outputs and dependencies without claiming semantic verification',()=>{
  const result=verifyRunEvidence({
    objective:'Build and explain a small application.',
    tasks:[
      {task_key:'implementation',status:'completed',result:{text:'Implementation output.'}},
      {task_key:'final_synthesis',status:'completed',result:{text:'Final deliverable.'}}
    ],
    dependencies:[{dependency_status:'completed',dependency_result:{text:'Implementation output.'}}]
  });
  assert.equal(result.verificationStatus,'structural_checks_passed');
  assert.equal(result.verified,false);
  assert.equal(result.semanticVerification,'not_performed');
  assert.equal(result.checks.every((check)=>check.passed),true);
});

test('deterministic verification flags missing task and dependency evidence',()=>{
  const result=verifyRunEvidence({
    objective:'Complete the task.',
    tasks:[{task_key:'research',status:'completed',result:{text:'   '}}],
    dependencies:[{dependency_status:'failed',dependency_result:{error:{code:'FAILED'}}}]
  });
  assert.equal(result.verificationStatus,'issues_found');
  assert.equal(result.verified,false);
  assert.deepEqual(result.findings.map((finding)=>finding.id),['task_outputs_present','dependency_outputs_present']);
});
