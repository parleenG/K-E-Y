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

test('independent provider review can verify a structurally complete run',()=>{
  const result=verifyRunEvidence({
    objective:'Deliver a secure workspace API.',
    tasks:[
      {task_key:'implementation',status:'completed',assigned_provider_connection_id:'provider-a',result:{text:'Implementation output.'}},
      {task_key:'final_synthesis',status:'completed',assigned_provider_connection_id:'provider-a',result:{text:'Final deliverable.'}},
      {task_key:'final_verification',status:'completed',assigned_provider_connection_id:'provider-b',input:{modelId:'review-model'},result:{
        model:'review-model',
        text:JSON.stringify({
          verdict:'pass',
          checks:[
            {name:'Objective coverage',status:'pass',evidence:'The deliverable covers the requested workspace API.'},
            {name:'Consistency',status:'pass',evidence:'The design uses the same workspace scope throughout.'},
            {name:'Evidence quality',status:'pass',evidence:'The result distinguishes implemented behavior from assumptions.'}
          ],
          issues:[]
        })
      }}
    ],
    dependencies:[{dependency_status:'completed',dependency_result:{text:'Final deliverable.'}}]
  });
  assert.equal(result.verified,true);
  assert.equal(result.verificationStatus,'independently_verified');
  assert.equal(result.semanticVerification,'independent_provider_review_passed');
  assert.equal(result.semanticReview.independent,true);
  assert.equal(result.checks.every((check)=>check.passed),true);
});

test('a reviewer on the same provider cannot certify the run',()=>{
  const result=verifyRunEvidence({
    objective:'Review the result.',
    tasks:[
      {task_key:'implementation',status:'completed',assigned_provider_connection_id:'provider-a',result:{text:'Implementation output.'}},
      {task_key:'final_synthesis',status:'completed',assigned_provider_connection_id:'provider-a',result:{text:'Final deliverable.'}},
      {task_key:'final_verification',status:'completed',assigned_provider_connection_id:'provider-a',result:{
        text:JSON.stringify({verdict:'pass',checks:[
          {name:'One',status:'pass',evidence:'Sufficient evidence one.'},
          {name:'Two',status:'pass',evidence:'Sufficient evidence two.'},
          {name:'Three',status:'pass',evidence:'Sufficient evidence three.'}
        ],issues:[]})
      }}
    ]
  });
  assert.equal(result.verified,false);
  assert.equal(result.verificationStatus,'not_independent');
});

test('a failed independent review keeps the run unverified',()=>{
  const result=verifyRunEvidence({
    objective:'Review the result.',
    tasks:[
      {task_key:'implementation',status:'completed',assigned_provider_connection_id:'provider-a',result:{text:'Implementation output.'}},
      {task_key:'final_synthesis',status:'completed',assigned_provider_connection_id:'provider-a',result:{text:'Final deliverable.'}},
      {task_key:'final_verification',status:'completed',assigned_provider_connection_id:'provider-b',result:{
        text:JSON.stringify({verdict:'needs_changes',checks:[
          {name:'Objective coverage',status:'pass',evidence:'The main objective is covered.'},
          {name:'Evidence quality',status:'fail',evidence:'The result contains unsupported claims.'},
          {name:'Consistency',status:'pass',evidence:'The sections are consistent.'}
        ],issues:['One claim has no supporting evidence.']})
      }}
    ]
  });
  assert.equal(result.verified,false);
  assert.equal(result.verificationStatus,'issues_found');
  assert.ok(result.findings.some((finding)=>finding.id==='independent_review_issue'));
});
