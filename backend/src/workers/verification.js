import { withWorkspaceTransaction } from '../db/pool.js';

function outputText(result) {
  if (!result || typeof result !== 'object') return '';
  for (const key of ['text','output','content']) {
    if (typeof result[key] === 'string' && result[key].trim()) return result[key].trim();
  }
  return '';
}


function parseReview(text) {
  const source = String(text || '').trim().replace(/^\`\`\`(?:json)?\s*/i, '').replace(/\s*\`\`\`$/, '');
  try { return JSON.parse(source); } catch {}
  const match = source.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try { return JSON.parse(match[0]); } catch { return null; }
}

function semanticReviewFor(task, allTasks) {
  if (!task) return null;
  const parsed = parseReview(outputText(task.result));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { performed: true, independent: false, passed: false, status: 'invalid_response', checks: [], issues: ['The independent verifier did not return valid JSON.'] };
  }
  const reviewerProviderId = task.assigned_provider_connection_id || null;
  const otherProviderIds = new Set(allTasks
    .filter((item) => item.task_key !== 'final_verification')
    .map((item) => item.assigned_provider_connection_id)
    .filter(Boolean));
  const independent = Boolean(reviewerProviderId && otherProviderIds.size > 0 && !otherProviderIds.has(reviewerProviderId));
  const checks = Array.isArray(parsed.checks) ? parsed.checks.slice(0, 12).map((check) => ({
    name: typeof check?.name === 'string' ? check.name.slice(0, 100) : '',
    status: check?.status === 'pass' ? 'pass' : 'fail',
    evidence: typeof check?.evidence === 'string' ? check.evidence.slice(0, 800) : ''
  })) : [];
  const issuesValid = Array.isArray(parsed.issues);
  const issues = Array.isArray(parsed.issues) ? parsed.issues.slice(0, 12).map((issue) => String(issue).slice(0, 500)) : parsed.issues ? [String(parsed.issues).slice(0, 500)] : [];
  const checksValid = checks.length >= 3 && checks.every((check) => check.name && check.status === 'pass' && check.evidence.trim().length >= 12);
  const passed = independent && String(parsed.verdict || '').toLowerCase() === 'pass' && checksValid && issuesValid && issues.length === 0;
  return {
    performed: true,
    independent,
    passed,
    status: !independent ? 'not_independent' : passed ? 'passed' : 'failed',
    verdict: ['pass','fail','needs_changes'].includes(String(parsed.verdict || '').toLowerCase()) ? String(parsed.verdict).toLowerCase() : 'invalid',
    model: typeof task.result?.model === 'string' ? task.result.model : task.input?.modelId || null,
    checks,
    issues
  };
}

export function verifyRunEvidence({ objective, tasks = [], dependencies = [] } = {}) {
  const rows = Array.isArray(tasks) ? tasks : [];
  const deps = Array.isArray(dependencies) ? dependencies : [];
  const allCompleted = rows.length > 0 && rows.every((task) => task.status === 'completed');
  const outputsPresent = rows.length > 0 && rows.every((task) => outputText(task.result).length > 0 && !task.result?.error);
  const dependencyOutputsPresent = deps.every((dependency) =>
    dependency.dependency_status === 'completed' && outputText(dependency.dependency_result).length > 0
  );
  const synthesis = rows.find((task) => task.task_key === 'final_synthesis');
  const synthesisPresent = !synthesis || outputText(synthesis.result).length > 0;
  const objectivePresent = typeof objective === 'string' && objective.trim().length > 0;
  const reviewerTask = rows.find((task) => task.task_key === 'final_verification');
  const semanticReview = semanticReviewFor(reviewerTask, rows);
  const checks = [
    { id: 'objective_present', label: 'Run objective recorded', passed: objectivePresent, details: objectivePresent ? 'The run has a recorded objective.' : 'The run objective is missing.' },
    { id: 'all_tasks_completed', label: 'All tasks completed', passed: allCompleted, details: allCompleted ? rows.length + ' task(s) completed.' : 'At least one task is missing or not completed.' },
    { id: 'task_outputs_present', label: 'Task outputs present', passed: outputsPresent, details: outputsPresent ? 'Every task returned non-empty output without an execution error.' : 'At least one task has empty output or an execution error.' },
    { id: 'dependency_outputs_present', label: 'Dependency evidence available', passed: dependencyOutputsPresent, details: dependencyOutputsPresent ? deps.length + ' dependency result(s) are available.' : 'At least one dependency result is missing or incomplete.' },
    { id: 'final_synthesis_present', label: 'Final synthesis output present', passed: synthesisPresent, details: synthesis ? (synthesisPresent ? 'The synthesis task returned output.' : 'The synthesis task returned no output.') : 'No separate synthesis task was required for this run.' }
  ];
  if (semanticReview) {
    checks.push({
      id: 'independent_provider_review',
      label: 'Independent provider review',
      passed: semanticReview.passed,
      details: semanticReview.status === 'passed'
        ? 'A different provider reviewed the final deliverable and passed at least three evidence checks.'
        : semanticReview.status === 'not_independent'
          ? 'The reviewer did not use a demonstrably separate provider connection.'
          : 'The independent reviewer found issues or returned an invalid review.'
    });
    checks.push(...semanticReview.checks.map((check, index) => ({
      id: 'independent_review_' + index,
      label: check.name || 'Independent review check',
      passed: check.status === 'pass',
      details: check.evidence || 'No supporting evidence was provided.'
    })));
  }
  const structuralPassed = checks.filter((check) => !check.id.startsWith('independent_')).every((check) => check.passed);
  const verified = structuralPassed && semanticReview?.passed === true;
  const verificationStatus = !structuralPassed
    ? 'issues_found'
    : semanticReview?.passed
      ? 'independently_verified'
      : semanticReview?.status === 'not_independent'
        ? 'not_independent'
        : semanticReview
          ? 'issues_found'
          : 'structural_checks_passed';
  const findings = checks.filter((check) => !check.passed).map((check) => ({ id: check.id, message: check.details }));
  if (semanticReview?.issues?.length) findings.push(...semanticReview.issues.map((message) => ({ id: 'independent_review_issue', message })));
  return {
    verified,
    verificationStatus,
    verificationType: semanticReview ? 'deterministic_plus_independent_provider_review' : 'deterministic_structure',
    semanticVerification: semanticReview?.passed ? 'independent_provider_review_passed' : semanticReview ? 'independent_provider_review_failed' : 'not_performed',
    verifiedAt: new Date().toISOString(),
    checks,
    semanticReview,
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
        'SELECT id,task_key,title,status,result,input,assigned_provider_connection_id,attempt_count FROM run_tasks WHERE workspace_id=$1 AND run_id=$2 ORDER BY created_at,task_key,id',
        [workspaceId, runId]
      );
      const dependencyRows = await db.query(
        `SELECT d.task_id,d.depends_on_task_id,p.task_key AS dependency_key,p.status AS dependency_status,p.result AS dependency_result
         FROM run_task_dependencies d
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
