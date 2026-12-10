function outputText(result) {
  if(typeof result==='string') return result;
  if(!result||typeof result!=='object') return '';
  if(typeof result.text==='string') return result.text;
  if(typeof result.output==='string') return result.output;
  return '';
}

export function verifyExecutionIntegrity({tasks=[],dependencies=[]}={}) {
  const taskEvidence=tasks.map(task=>{
    const output=outputText(task.result);
    const dependencyRows=dependencies.filter(edge=>edge.task_id===task.id);
    const dependenciesSatisfied=dependencyRows.every(edge=>edge.parent_status==='completed');
    return {
      taskKey:task.task_key,
      status:task.status,
      outputCharacters:output.length,
      attempts:Number(task.attempt_count)||0,
      dependencyCount:dependencyRows.length,
      dependenciesSatisfied,
      taskCompleted:task.status==='completed',
      outputPresent:output.trim().length>0
    };
  });
  const checks=[
    {name:'tasks_present',passed:tasks.length>0},
    {name:'all_tasks_completed',passed:taskEvidence.every(item=>item.taskCompleted)},
    {name:'all_task_outputs_present',passed:taskEvidence.every(item=>item.outputPresent)},
    {name:'dependencies_completed',passed:taskEvidence.every(item=>item.dependenciesSatisfied)}
  ];
  const passed=checks.every(check=>check.passed);
  return {
    passed,
    verified:false,
    verificationStatus:passed?'execution_checks_passed':'execution_checks_failed',
    verificationScope:'execution_integrity_only',
    contentAccuracyVerified:false,
    checks,
    evidence:taskEvidence
  };
}
