const VERDICTS=new Set(['pass','fail','needs_review']);
const CHECK_STATES=new Set(['pass','fail','uncertain']);

function boundedText(value,max){
 return typeof value==='string'?value.trim().slice(0,max):'';
}

export function parseVerificationResult(result){
 const raw=boundedText(result?.text||result?.output,20000);
 if(!raw)return{valid:false,status:'unavailable',summary:'The independent review did not return a result.',checks:[]};
 const normalized=raw.replace(/^\s*```(?:json)?\s*/i,'').replace(/\s*```\s*$/,'').trim();
 let parsed;
 try{parsed=JSON.parse(normalized);}catch{return{valid:false,status:'invalid_response',summary:'The independent review response was not valid structured JSON.',checks:[]};}
 if(!parsed||typeof parsed!=='object'||Array.isArray(parsed)||!VERDICTS.has(parsed.verdict)||!Array.isArray(parsed.checks)||parsed.checks.length<1||parsed.checks.length>20){
  return{valid:false,status:'invalid_response',summary:'The independent review response did not match the required verification format.',checks:[]};
 }
 const checks=parsed.checks.map((check)=>({
  criterion:boundedText(check?.criterion,240),
  status:CHECK_STATES.has(check?.status)?check.status:'uncertain',
  evidence:boundedText(check?.evidence,1200)
 }));
 if(checks.some((check)=>!check.criterion||!check.evidence)){
  return{valid:false,status:'invalid_response',summary:'The independent review omitted evidence for one or more checks.',checks};
 }
 const summary=boundedText(parsed.summary,2000);
 if(!summary)return{valid:false,status:'invalid_response',summary:'The independent review omitted its summary.',checks};
 return{valid:true,verdict:parsed.verdict,summary,checks,allChecksPassed:checks.every((check)=>check.status==='pass')};
}

export function deriveRunVerification(tasks){
 const reviewer=tasks.find((task)=>task.task_key==='final_verification');
 if(!reviewer)return{verified:false,status:'not_run',details:null};
 if(reviewer.result?.verificationError||reviewer.result?.error){
  return{verified:false,status:'unavailable',details:{method:'independent_model_review',status:'unavailable',summary:'The independent review could not be completed after its allowed attempts.',checks:[]}};
 }
 const parsed=parseVerificationResult(reviewer.result);
 if(!parsed.valid){
  return{verified:false,status:parsed.status,details:{method:'independent_model_review',status:parsed.status,summary:parsed.summary,checks:parsed.checks}};
 }
 const synthesis=tasks.find((task)=>task.task_key==='final_synthesis');
 const reviewerModel=reviewer.input?.modelId||null;
 const synthesisModel=synthesis?.input?.modelId||null;
 const synthesisProviderType=synthesis?.input?.providerType||null;
 const reviewerProviderType=reviewer.input?.providerType||null;
 const separateProvider=Boolean(synthesisProviderType&&reviewerProviderType&&synthesisProviderType!==reviewerProviderType);
 const separateModel=Boolean(reviewerModel&&synthesisModel&&reviewerModel!==synthesisModel);
 const independent=separateProvider||separateModel;
 let status;
 if(parsed.verdict==='fail')status='failed';
 else if(parsed.verdict==='needs_review')status='needs_review';
 else if(!parsed.allChecksPassed)status='failed';
 else status=independent?'passed':'limited_independence';
 const details={
  method:'independent_model_review',
  status,
  verdict:parsed.verdict,
  summary:parsed.summary,
  checks:parsed.checks,
  independence:independent?'separate_provider_or_model':'same_provider_and_model'
 };
 return{verified:status==='passed',status,details};
}
