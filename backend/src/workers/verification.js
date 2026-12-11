import { withWorkspaceTransaction } from '../db/pool.js';

function outputText(result) {
  if (!result || typeof result !== 'object') return '';
  for (const key of ['text','output','content']) {
    if (typeof result[key] === 'string' && result[key].trim()) return result[key].trim();
  }
  return '';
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
  const checks = [
    { id: 'objective_present', label: 'Run objective recorded', passed: objectivePresent, details: objectivePresent ? 'The run has a recorded objective.' : 'The run objective is missing.' },
    { id: 'all_tasks_completed', label: 'All tasks completed', passed: allCompleted, details: allCompleted ? rows.length + ' task(s) completed.' : 'At least one task is missing or not completed.' },
    { id: 'task_outputs_present', label: 'Task outputs present', passed: outputsPresent, details: outputsPresent ? 'Every task returned non-empty output without an execution error.' : 'At least one task has empty output or an execution error.' },
    { id: 'dependency_outputs_present', label: 'Dependency evidence available', passed: dependencyOutputsPresent, details: dependencyOutputsPresent ? deps.length + ' dependency result(s) are available.' : 'At least one dependency result is missing or incomplete.' },
    { id: 'final_synthesis_present', label: 'Final synthesis output present', passed: synthesisPresent, details: synthesis ? (synthesisPresent ? 'The synthesis task returned output.' : 'The synthesis task returned no output.') : 'No separate synthesis task was required for this run.' }
  ];
  const passed = checks.every((check) => check.passed);
  return {
    verified: false,
    verificationStatus: passed ? 'structural_checks_passed' : 'issues_found',
    verificationType: 'deterministic_structure',
    semanticVerification: 'not_performed',
    verifiedAt: new Date().toISOString(),
    checks,
    findings: checks.filter((check) => !check.passed).map((check) => ({ id: check.id, message: check.details }))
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
        'SELECT id,task_key,title,status,result,attempt_count FROM run_tasks WHERE workspace_id=$1 AND run_id=$2 ORDER BY created_at,task_key,id',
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
