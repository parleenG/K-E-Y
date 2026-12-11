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

const passingReview=JSON.stringify({
  verdict:'pass',
  summary:'The deliverable meets the objective.',
  checks:[
    {criterion:'The requested behavior is present.',status:'pass',evidence:'The synthesis includes the requested behavior.'},
    {criterion:'Specialist evidence is consistent.',status:'pass',evidence:'The specialist outputs support the final conclusion.'}
  ]
});

test('deterministic checks plus a separate-model review are required for verified status',()=>{
  const result=verifyRunEvidence({
    objective:'Build the requested application.',
    tasks:[
      {task_key:'implementation',status:'completed',result:{text:'Implementation evidence.'}},
      {task_key:'final_synthesis',status:'completed',input:{modelId:'model-a',providerType:'openai'},result:{text:'Final deliverable.'}},
      {task_key:'final_verification',status:'completed',input:{modelId:'model-b',providerType:'openai'},result:{text:passingReview}}
    ],
    dependencies:[{dependency_status:'completed',dependency_result:{text:'Implementation evidence.'}}]
  });
  assert.equal(result.verified,true);
  assert.equal(result.verificationStatus,'verified');
  assert.equal(result.semanticVerification,'passed');
  assert.equal(result.verificationType,'deterministic_structure_and_independent_model_review');
  assert.equal(result.checks.every((check)=>check.passed),true);
});

test('same-provider same-model review is not labelled independently verified',()=>{
  const result=verifyRunEvidence({
    objective:'Complete the objective.',
    tasks:[
      {task_key:'final_synthesis',status:'completed',input:{modelId:'model-a',providerType:'openai'},result:{text:'Deliverable.'}},
      {task_key:'final_verification',status:'completed',input:{modelId:'model-a',providerType:'openai'},result:{text:passingReview}}
    ],
    dependencies:[]
  });
  assert.equal(result.verified,false);
  assert.equal(result.verificationStatus,'model_review_limited_independence');
  assert.equal(result.semanticVerification,'limited_independence');
});

test('model review failure, uncertainty and invalid responses never pass verification',()=>{
  const synthesis={task_key:'final_synthesis',status:'completed',input:{modelId:'model-a',providerType:'openai'},result:{text:'Deliverable.'}};
  const separate={status:'completed',input:{modelId:'model-b',providerType:'gemini'}};
  const failed=verifyRunEvidence({
    objective:'Complete the objective.',
    tasks:[synthesis,{...separate,task_key:'final_verification',result:{text:JSON.stringify({verdict:'fail',summary:'A required behavior is missing.',checks:[{criterion:'Required behavior',status:'fail',evidence:'The requested behavior is absent.'}]})}}],
    dependencies:[]
  });
  assert.equal(failed.verified,false);
  assert.equal(failed.verificationStatus,'model_review_failed');

  const needsReview=verifyRunEvidence({
    objective:'Complete the objective.',
    tasks:[synthesis,{...separate,task_key:'final_verification',result:{text:JSON.stringify({verdict:'needs_review',summary:'Evidence is insufficient.',checks:[{criterion:'Correctness',status:'uncertain',evidence:'The output does not establish this claim.'}]})}}],
    dependencies:[]
  });
  assert.equal(needsReview.verificationStatus,'model_review_needs_review');

  const passWithUncertainEvidence=verifyRunEvidence({
    objective:'Complete the objective.',
    tasks:[synthesis,{...separate,task_key:'final_verification',result:{text:JSON.stringify({verdict:'pass',summary:'The reviewer found a possible gap.',checks:[{criterion:'Correctness',status:'uncertain',evidence:'The supplied output does not establish this criterion.'}]})}}],
    dependencies:[]
  });
  assert.equal(passWithUncertainEvidence.verificationStatus,'model_review_needs_review');
  assert.equal(passWithUncertainEvidence.verified,false);

  const unavailable=verifyRunEvidence({
    objective:'Complete the objective.',
    tasks:[synthesis,{...separate,task_key:'final_verification',result:{verificationError:{code:'PROVIDER_UNAVAILABLE'}}}],
    dependencies:[]
  });
  assert.equal(unavailable.verificationStatus,'model_review_unavailable');

  const invalid=verifyRunEvidence({
    objective:'Complete the objective.',
    tasks:[synthesis,{...separate,task_key:'final_verification',result:{text:'not JSON'}}],
    dependencies:[]
  });
  assert.equal(invalid.verificationStatus,'model_review_invalid_response');
});

test('truncated dependency evidence prevents a passing model review from claiming verification',()=>{
  const result=verifyRunEvidence({
    objective:'Complete the objective.',
    tasks:[
      {task_key:'final_synthesis',status:'completed',input:{modelId:'model-a',providerType:'openai'},result:{text:'Deliverable.'}},
      {task_key:'final_verification',status:'completed',input:{modelId:'model-b',providerType:'gemini'},result:{text:passingReview}}
    ],
    dependencies:[{dependency_status:'completed',dependency_result:{text:'Evidence.'},output_truncated:true}]
  });
  assert.equal(result.verified,false);
  assert.equal(result.verificationStatus,'model_review_needs_review');
  assert.equal(result.modelReview.evidenceTruncated,true);
  assert.match(result.modelReview.summary,/evidence was truncated/i);
});

test('a passing model review cannot override failed deterministic structural checks',()=>{
  const result=verifyRunEvidence({
    objective:'Complete the objective.',
    tasks:[
      {task_key:'final_synthesis',status:'completed',input:{modelId:'model-a',providerType:'openai'},result:{text:'Deliverable.'}},
      {task_key:'final_verification',status:'completed',input:{modelId:'model-b',providerType:'gemini'},result:{text:passingReview}}
    ],
    dependencies:[{dependency_status:'failed',dependency_result:{error:{code:'FAILED'}}}]
  });
  assert.equal(result.verified,false);
  assert.equal(result.verificationStatus,'issues_found');
  assert.ok(result.findings.some((finding)=>finding.id==='dependency_outputs_present'));
});
