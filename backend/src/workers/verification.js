import { withWorkspaceTransaction } from '../db/pool.js';

function outputText(result) {
  if (!result || typeof result !== 'object') return '';
  for (const key of ['text','output','content']) {
    if (typeof result[key] === 'string' && result[key].trim()) return result[key].trim();
  }
  return '';
}

function boundedText(value,max) {
  return typeof value==='string'?value.trim().slice(0,max):'';
}

function parseIndependentReview(result) {
  const raw=boundedText(result?.text||result?.output,20000);
  if(!raw)return{valid:false,status:'unavailable',summary:'The independent model review did not return a result.',checks:[]};
  const normalized=raw.replace(/^\s*```(?:json)?\s*/i,'').replace(/\s*```\s*$/,'').trim();
  let parsed;
  try{parsed=JSON.parse(normalized);}catch{return{valid:false,status:'invalid_response',summary:'The independent model review response was not valid structured JSON.',checks:[]};}
  const verdicts=new Set(['pass','fail','needs_review']);
  const states=new Set(['pass','fail','uncertain']);
  if(!parsed||typeof parsed!=='object'||Array.isArray(parsed)||!verdicts.has(parsed.verdict)||!Array.isArray(parsed.checks)||parsed.checks.length<1||parsed.checks.length>8){
    return{valid:false,status:'invalid_response',summary:'The independent model review did not match the required verification format.',checks:[]};
  }
  const checks=parsed.checks.map((check)=>({
    criterion:boundedText(check?.criterion,240),
    status:states.has(check?.status)?check.status:'uncertain',
    evidence:boundedText(check?.evidence,1200)
  }));
  if(checks.some((check)=>!check.criterion||!check.evidence)){
    return{valid:false,status:'invalid_response',summary:'The independent model review omitted evidence for one or more checks.',checks};
  }
  const summary=boundedText(parsed.summary,2000);
  if(!summary)return{valid:false,status:'invalid_response',summary:'The independent model review omitted its summary.',checks};
  return{valid:true,verdict:parsed.verdict,summary,checks,allChecksPassed:checks.every((check)=>check.status==='pass')};
}

function evaluateIndependentReview(tasks, dependencies = []) {
  const reviewer=tasks.find((task)=>task.task_key==='final_verification');
  const truncatedEvidence=dependencies.some((dependency)=>dependency.output_truncated===true);
  if(!reviewer)return{verified:false,status:'not_performed',details:null};
  if(reviewer.result?.verificationError||reviewer.result?.error){
    return{verified:false,status:'unavailable',details:{method:'independent_model_review',status:'unavailable',summary:'The independent model review could not be completed after its allowed attempts.',checks:[]}};
  }
  const parsed=parseIndependentReview(reviewer.result);
  if(!parsed.valid){
    return{verified:false,status:parsed.status,details:{method:'independent_model_review',status:parsed.status,summary:parsed.summary,checks:parsed.checks}};
  }
  const synthesis=tasks.find((task)=>task.task_key==='final_synthesis');
  const reviewerModel=reviewer.input?.modelId||null;
  const synthesisModel=synthesis?.input?.modelId||null;
  const reviewerProvider=reviewer.input?.providerType||null;
  const synthesisProvider=synthesis?.input?.providerType||null;
  const separateProvider=Boolean(reviewerProvider&&synthesisProvider&&reviewerProvider!==synthesisProvider);
  const separateModel=Boolean(reviewerModel&&synthesisModel&&reviewerModel!==synthesisModel);
  const independent=separateProvider||separateModel;
  let status;
  const hasFailedCheck=parsed.checks.some((check)=>check.status==='fail');
  const hasUncertainCheck=parsed.checks.some((check)=>check.status==='uncertain');
  if(parsed.verdict==='fail'||hasFailedCheck)status='failed';
  else if(parsed.verdict==='needs_review'||hasUncertainCheck||truncatedEvidence)status='needs_review';
  else status=independent?'passed':'limited_independence';
  return{
    verified:status==='passed',
    status,
    details:{
      method:'independent_model_review',
      status,
      verdict:parsed.verdict,
      summary:truncatedEvidence?'The reviewer returned a result, but dependency evidence was truncated; this review is inconclusive.':parsed.summary,
      checks:parsed.checks,
      independence:independent?'separate_provider_or_model':'same_provider_and_model',
      evidenceTruncated:truncatedEvidence
    }
  };
}

export function verifyRunEvidence({ objective, tasks = [], dependencies = [] } = {}) {
  const rows = Array.isArray(tasks) ? tasks : [];
  const deps = Array.isArray(dependencies) ? dependencies : [];
  const deliverableTasks=rows.filter((task)=>task.task_key!=='final_verification');
  const allCompleted = rows.length > 0 && rows.every((task) => task.status === 'completed');
  const outputsPresent = deliverableTasks.length > 0 && deliverableTasks.every((task) => outputText(task.result).length > 0 && !task.result?.error);
  const dependencyOutputsPresent = deps.every((dependency) =>
    dependency.dependency_status === 'completed' && outputText(dependency.dependency_result).length > 0
  );
  const synthesis = rows.find((task) => task.task_key === 'final_synthesis');
  const synthesisPresent = !synthesis || outputText(synthesis.result).length > 0;
  const objectivePresent = typeof objective === 'string' && objective.trim().length > 0;
  const checks = [
    { id: 'objective_present', label: 'Run objective recorded', passed: objectivePresent, details: objectivePresent ? 'The run has a recorded objective.' : 'The run objective is missing.' },
    { id: 'all_tasks_completed', label: 'All tasks completed', passed: allCompleted, details: allCompleted ? rows.length + ' task(s) completed.' : 'At least one task is missing or not completed.' },
    { id: 'task_outputs_present', label: 'Task outputs present', passed: outputsPresent, details: outputsPresent ? 'Every deliverable task returned non-empty output without an execution error.' : 'At least one deliverable task has empty output or an execution error.' },
    { id: 'dependency_outputs_present', label: 'Dependency evidence available', passed: dependencyOutputsPresent, details: dependencyOutputsPresent ? deps.length + ' dependency result(s) are available.' : 'At least one dependency result is missing or incomplete.' },
    { id: 'final_synthesis_present', label: 'Final synthesis output present', passed: synthesisPresent, details: synthesis ? (synthesisPresent ? 'The synthesis task returned output.' : 'The synthesis task returned no output.') : 'No separate synthesis task was required for this run.' }
  ];
  const structuralPassed = checks.every((check) => check.passed);
  const modelReview=evaluateIndependentReview(rows,deps);
  const modelChecks=(modelReview.details?.checks||[]).map((check,index)=>({
    id:'model_review_'+index,
    label:check.criterion,
    passed:check.status==='pass',
    details:check.evidence,
    type:'independent_model_review'
  }));
  const combinedChecks=[...checks,...modelChecks];
  const verified=structuralPassed&&modelReview.verified;
  let verificationStatus;
  if(!structuralPassed)verificationStatus='issues_found';
  else if(modelReview.status==='passed')verificationStatus='verified';
  else if(modelReview.status==='not_performed')verificationStatus='structural_checks_passed';
  else verificationStatus='model_review_'+modelReview.status;
  const findings=[
    ...checks.filter((check)=>!check.passed).map((check)=>({id:check.id,message:check.details})),
    ...modelChecks.filter((check)=>!check.passed).map((check)=>({id:check.id,message:check.details})),
    ...(structuralPassed&&modelReview.status!=='passed'&&modelReview.status!=='not_performed'
      ?[{id:'model_review_'+modelReview.status,message:modelReview.details?.summary||'Independent model review did not pass.'}]
      :[])
  ];
  return {
    verified,
    verificationStatus,
    verificationType:'deterministic_structure_and_independent_model_review',
    semanticVerification:modelReview.status,
    modelReview:modelReview.details,
    verifiedAt:new Date().toISOString(),
    checks:combinedChecks,
    findings
  };
}

export function createRunVerifier({ databaseContext = { withWorkspaceTransaction } } = {}) {
  return async function verifyRun({ userId, workspaceId, runId }) {
    return databaseContext.withWorkspaceTransaction(userId, workspaceId, async (db) => {
      const run = await db.query(
        'SELECT objective,status FROM runs WHERE workspace_id=$1 AND id=$2',
        [workspaceId, runId]
      );
      if (!run.rowCount || run.rows[0].status !== 'verifying') {
        const error = new Error('Run is not awaiting verification.');
        error.code = 'RUN_NOT_VERIFYING';
        throw error;
      }
      const taskRows = await db.query(
        'SELECT id,task_key,title,status,result,attempt_count,assigned_provider_connection_id,input FROM run_tasks WHERE workspace_id=$1 AND run_id=$2 ORDER BY created_at,task_key,id',
        [workspaceId, runId]
      );
      const dependencyRows = await db.query(
        `SELECT d.task_id,d.depends_on_task_id,p.task_key AS dependency_key,p.status AS dependency_status,p.result AS dependency_result,
           CASE WHEN t.task_key='final_verification' AND LENGTH(COALESCE(p.result->>'text',p.result->>'output',''))>3000 THEN true ELSE false END AS output_truncated
         FROM run_task_dependencies d
         JOIN run_tasks t ON t.workspace_id=d.workspace_id AND t.id=d.task_id
         JOIN run_tasks p ON p.workspace_id=d.workspace_id AND p.id=d.depends_on_task_id
         WHERE d.workspace_id=$1 AND d.run_id=$2
         ORDER BY d.task_id,d.depends_on_task_id`,
        [workspaceId, runId]
      );
      return verifyRunEvidence({
        objective: run.rows[0].objective,
        tasks: taskRows.rows,
        dependencies: dependencyRows.rows
      });
    });
  };
}
