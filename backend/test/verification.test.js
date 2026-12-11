import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveRunVerification, parseVerificationResult } from '../src/workers/verification.js';

const passingText=JSON.stringify({
 verdict:'pass',
 summary:'The deliverable meets the stated acceptance criteria.',
 checks:[
  {criterion:'Required behavior is present.',status:'pass',evidence:'The output implements the requested behavior.'},
  {criterion:'No unsupported claims are presented.',status:'pass',evidence:'Claims are supported by the supplied task results.'}
 ]
});

test('verification parser accepts evidenced passing checks, including JSON code fences',()=>{
 const parsed=parseVerificationResult({text:'```json\n'+passingText+'\n```'});
 assert.equal(parsed.valid,true);
 assert.equal(parsed.verdict,'pass');
 assert.equal(parsed.allChecksPassed,true);
 assert.equal(parsed.checks.length,2);
});

test('verification parser rejects malformed, incomplete and unevidenced results',()=>{
 assert.equal(parseVerificationResult({text:'not json'}).status,'invalid_response');
 assert.equal(parseVerificationResult({text:''}).status,'unavailable');
 const missingEvidence=parseVerificationResult({text:JSON.stringify({verdict:'pass',summary:'Looks good.',checks:[{criterion:'Coverage',status:'pass',evidence:''}]})});
 assert.equal(missingEvidence.status,'invalid_response');
 const noChecks=parseVerificationResult({text:JSON.stringify({verdict:'pass',summary:'Looks good.',checks:[]})});
 assert.equal(noChecks.status,'invalid_response');
});

test('a pass is verified only when the reviewer uses a different provider or model',()=>{
 const base=[
  {task_key:'final_synthesis',input:{modelId:'model-a'},assigned_provider_connection_id:'provider-a'},
  {task_key:'final_verification',input:{modelId:'model-b'},assigned_provider_connection_id:'provider-a',result:{text:passingText}}
 ];
 const separateModel=deriveRunVerification(base);
 assert.equal(separateModel.verified,true);
 assert.equal(separateModel.status,'passed');
 assert.equal(separateModel.details.independence,'separate_provider_or_model');

 const sameModel=deriveRunVerification([
  base[0],
  {...base[1],input:{modelId:'model-a'}}
 ]);
 assert.equal(sameModel.verified,false);
 assert.equal(sameModel.status,'limited_independence');

 const sameVendorDifferentConnection=deriveRunVerification([
  {task_key:'final_synthesis',input:{modelId:'model-a',providerType:'openai'},assigned_provider_connection_id:'connection-a'},
  {task_key:'final_verification',input:{modelId:'model-a',providerType:'openai'},assigned_provider_connection_id:'connection-b',result:{text:passingText}}
 ]);
 assert.equal(sameVendorDifferentConnection.status,'limited_independence');

 const separateProvider=deriveRunVerification([
  {task_key:'final_synthesis',input:{modelId:'model-a',providerType:'openai'},assigned_provider_connection_id:'connection-a'},
  {task_key:'final_verification',input:{modelId:'model-a',providerType:'gemini'},assigned_provider_connection_id:'connection-b',result:{text:passingText}}
 ]);
 assert.equal(separateProvider.verified,true);
});

test('failed, uncertain and unavailable reviews never claim verification',()=>{
 const synthesis={task_key:'final_synthesis',input:{modelId:'model-a'},assigned_provider_connection_id:'provider-a'};
 const failed=deriveRunVerification([
  synthesis,
  {task_key:'final_verification',input:{modelId:'model-b'},assigned_provider_connection_id:'provider-a',result:{text:JSON.stringify({verdict:'fail',summary:'A required behavior is missing.',checks:[{criterion:'Required behavior',status:'fail',evidence:'The expected behavior is absent.'}]})}}
 ]);
 assert.equal(failed.verified,false);
 assert.equal(failed.status,'failed');

 const review=deriveRunVerification([
  synthesis,
  {task_key:'final_verification',input:{modelId:'model-b'},assigned_provider_connection_id:'provider-a',result:{text:JSON.stringify({verdict:'needs_review',summary:'Evidence is insufficient.',checks:[{criterion:'Correctness',status:'uncertain',evidence:'The output does not establish this claim.'}]})}}
 ]);
 assert.equal(review.status,'needs_review');

 const unavailable=deriveRunVerification([
  synthesis,
  {task_key:'final_verification',result:{verificationError:{code:'PROVIDER_UPSTREAM_ERROR'}}}
 ]);
 assert.equal(unavailable.status,'unavailable');
 assert.equal(unavailable.verified,false);
});

test('runs without a verification task remain explicitly unverified',()=>{
 assert.deepEqual(deriveRunVerification([{task_key:'final_synthesis'}]),{verified:false,status:'not_run',details:null});
});
