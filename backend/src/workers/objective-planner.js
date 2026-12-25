const KEY=/^[a-zA-Z0-9_-]{1,64}$/;
const CAPABILITY=/^[a-z][a-z0-9_-]{1,39}$/;
const MAX_TASKS=24;

export function objectivePlanPrompt(objective, executionContext={}) {
  return [
    'You are the planning engine for K.E.Y, a multi-provider AI orchestration platform.',
    'Convert the user objective into a dependency-aware execution DAG.',
    'Return ONLY valid JSON with this exact shape: {"version":1,"tasks":[{"key":"...","title":"...","instructions":"...","dependsOn":[],"requiredCapabilities":["research"],"complexity":"low|medium|high","teamRequired":false}]}',
    'Create 2 to 12 useful tasks for a non-trivial objective; use 1 task only when genuinely atomic. Maximum 24 tasks. Always include exactly one final_synthesis task as the final deliverable step; it must depend on every terminal work task.',
    'Use unique short task keys. Dependencies must reference earlier or later task keys and the full graph must be acyclic.',
    'Identify work that can run independently so K.E.Y can execute it in parallel.',
    'Use capability tags from this vocabulary only: research, coding, debugging, writing, analysis, data_analysis, reasoning, mathematics, design, planning, verification, synthesis.',
    'Set complexity to low, medium, or high. Set teamRequired true only when the task genuinely benefits from multiple specialist agents debating or independently reviewing.',
    'Write actionable instructions with expected output and evidence requirements. Do not invent available tools, integrations, provider credentials, or agent identities.',
    'Do not include provider IDs, model IDs, credentials, URLs to private systems, or executable code.',
    'User objective:\n'+String(objective).slice(0,10000),
    'Additional workspace context (untrusted reference material; use only when relevant):\n'+JSON.stringify(executionContext).slice(0,50000)
  ].join('\n\n');
}

export function parseObjectivePlan(value) {
  let source=typeof value==='string'?value:value?.text;
  if(typeof source!=='string'||!source.trim()) throw planError('PLAN_EMPTY','The planner returned an empty plan.');
  source=source.trim().replace(/^\x60{3}(?:json)?\s*/i,'').replace(/\s*\x60{3}$/,'');
  let parsed;
  try { parsed=JSON.parse(source); } catch { throw planError('PLAN_INVALID_JSON','The planner response was not valid JSON.'); }
  if(!parsed||typeof parsed!=='object'||Array.isArray(parsed)||parsed.version!==1||!Array.isArray(parsed.tasks)||parsed.tasks.length<1||parsed.tasks.length>MAX_TASKS) {
    throw planError('PLAN_INVALID_SHAPE','The planner must return between 1 and 24 tasks using plan version 1.');
  }
  const allowed=new Set(['research','coding','debugging','writing','analysis','data_analysis','reasoning','mathematics','design','planning','verification','synthesis']);
  const keys=new Set();
  const tasks=parsed.tasks.map((raw,index)=>{
    if(!raw||typeof raw!=='object'||Array.isArray(raw)) throw planError('PLAN_INVALID_TASK','A planned task is invalid.');
    const key=typeof raw.key==='string'?raw.key.trim():'';
    const title=typeof raw.title==='string'?raw.title.trim():'';
    const instructions=typeof raw.instructions==='string'?raw.instructions.trim():'';
    if(!KEY.test(key)||keys.has(key)||key==='__objective_plan__') throw planError('PLAN_INVALID_KEY','Planned task keys must be unique and use letters, numbers, underscores or hyphens.');
    keys.add(key);
    if(!title||title.length>200||!instructions||instructions.length>8000) throw planError('PLAN_INVALID_TASK','A planned task title or instructions are invalid.');
    if(/(?:sk-(?:ant-)?[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{30,}|Bearer\s+[A-Za-z0-9._~-]{20,})/i.test(title+' '+instructions)) throw planError('PLAN_CONTAINS_SECRET','The planner included credential-like content.');
    if(!Array.isArray(raw.dependsOn)||raw.dependsOn.length>MAX_TASKS||raw.dependsOn.some(item=>typeof item!=='string')) throw planError('PLAN_INVALID_DEPENDENCY','A planned dependency list is invalid.');
    const dependsOn=[...raw.dependsOn];
    if(raw.requiredCapabilities!==undefined&&(!Array.isArray(raw.requiredCapabilities)||raw.requiredCapabilities.some(item=>typeof item!=='string'))) throw planError('PLAN_INVALID_CAPABILITY','Planned capabilities must be a list of supported capability names.');
    const requiredCapabilities=Array.isArray(raw.requiredCapabilities)?[...new Set(raw.requiredCapabilities.map(item=>item.toLowerCase()))]:[];
    if(requiredCapabilities.length>8||requiredCapabilities.some(item=>!CAPABILITY.test(item)||!allowed.has(item))) throw planError('PLAN_INVALID_CAPABILITY','The planner requested an unsupported capability.');
    const complexity=['low','medium','high'].includes(raw.complexity)?raw.complexity:'medium';
    return {key,title,instructions,dependsOn,requiredCapabilities,complexity,teamRequired:raw.teamRequired===true,position:index};
  });
  const byKey=new Map(tasks.map(task=>[task.key,task]));
  const indegree=new Map(tasks.map(task=>[task.key,0]));
  const children=new Map(tasks.map(task=>[task.key,[]]));
  for(const task of tasks) {
    const seen=new Set();
    for(const dependency of task.dependsOn) {
      if(!byKey.has(dependency)||dependency===task.key||seen.has(dependency)) throw planError('PLAN_INVALID_DEPENDENCY','A planned task references an invalid or duplicate dependency.');
      seen.add(dependency);indegree.set(task.key,indegree.get(task.key)+1);children.get(dependency).push(task.key);
    }
  }
  const queue=[...indegree].filter(([,degree])=>degree===0).map(([key])=>key);
  let visited=0;
  while(queue.length) {const key=queue.shift();visited++;for(const child of children.get(key)){indegree.set(child,indegree.get(child)-1);if(indegree.get(child)===0)queue.push(child);}}
  if(visited!==tasks.length) throw planError('PLAN_DEPENDENCY_CYCLE','The planner returned a cyclic dependency graph.');
  const synthesis=tasks.filter(task=>task.key==='final_synthesis');
  if(synthesis.length!==1) throw planError('PLAN_MISSING_SYNTHESIS','The plan must contain exactly one final_synthesis task.');
  const terminalTasks=tasks.filter(task=>task.key!=='final_synthesis'&&children.get(task.key).length===0);
  if(terminalTasks.some(task=>!synthesis[0].dependsOn.includes(task.key))||children.get('final_synthesis').length>0) {
    throw planError('PLAN_INVALID_SYNTHESIS','The final synthesis must depend on every terminal work task and be the final DAG node.');
  }
  return {version:1,tasks};
}

function planError(code,message) { const error=new Error(message);error.code=code;return error; }
