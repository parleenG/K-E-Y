import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bot, Play, Loader2, CheckCircle2, AlertTriangle, RefreshCw, X, ShieldCheck, Clock
} from 'lucide-react';

const ROLE_DEFINITIONS = [
  { id: 'planner', label: 'Planner', description: 'Builds the execution plan and acceptance criteria.' },
  { id: 'executor', label: 'Executor', description: 'Produces the work and handles requested revisions.' },
  { id: 'synthesizer', label: 'Synthesizer', description: 'Creates the final result for downstream DAG tasks.' },
  { id: 'arbiter', label: 'Arbiter', description: 'Only runs when the critics cannot reach consensus.' }
];

function modelIdOf(model) {
  return String(model?.id || model?.modelId || model?.name || '').trim();
}
function providerLabel(provider) {
  return provider?.name || provider?.displayName || provider?.typeId || 'Connected provider';
}
async function readApi(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error?.message || data?.message || 'Request failed (' + response.status + ').');
  return data;
}

function RoleCard({ role, label, description, providers, value, onChange }) {
  const provider = providers.find((item) => item.serverConnectionId === value.providerConnectionId);
  const models = (provider?.models || []).filter((model) => model.enabled !== false && modelIdOf(model));
  return (
    <section className="key-team-role rounded-xl border border-slate-200 bg-white p-3 space-y-2">
      <div className="flex items-center gap-2">
        <span className="w-7 h-7 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center"><Bot className="w-4 h-4" /></span>
        <div className="min-w-0"><h3 className="text-sm font-semibold text-slate-900">{label}</h3><p className="text-[11px] text-slate-500">{description}</p></div>
      </div>
      <label className="block space-y-1">
        <span className="text-[11px] font-semibold text-slate-600">Provider connection</span>
        <select value={value.providerConnectionId} onChange={(event) => {
          const next = providers.find((item) => item.serverConnectionId === event.target.value);
          const nextModel = (next?.models || []).find((model) => model.enabled !== false && modelIdOf(model));
          onChange({ providerConnectionId: event.target.value, modelId: modelIdOf(nextModel) });
        }} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm">
          {providers.map((item) => <option key={item.serverConnectionId} value={item.serverConnectionId}>{providerLabel(item)}</option>)}
        </select>
      </label>
      <label className="block space-y-1">
        <span className="text-[11px] font-semibold text-slate-600">Model</span>
        <select value={value.modelId} onChange={(event) => onChange({ ...value, modelId: event.target.value })} disabled={!models.length} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm">
          {models.map((model) => <option key={modelIdOf(model)} value={modelIdOf(model)}>{model.name || modelIdOf(model)}</option>)}
        </select>
        {!models.length && <span className="text-[10px] text-amber-700">No enabled models are available for this provider connection.</span>}
      </label>
    </section>
  );
}

export default function AgentTeamsWorkspace({ workspaceId, projectId = null, authUser, providers = [], agents = [], showToast = () => {} }) {
  const [objective, setObjective] = useState('');
  const [sharedContext, setSharedContext] = useState('');
  const [assignedAgentId, setAssignedAgentId] = useState('');
  const [maxRounds, setMaxRounds] = useState(1);
  const [criticCount, setCriticCount] = useState(2);
  const [roles, setRoles] = useState({
    planner: { providerConnectionId: '', modelId: '' },
    executor: { providerConnectionId: '', modelId: '' },
    critic1: { providerConnectionId: '', modelId: '' },
    critic2: { providerConnectionId: '', modelId: '' },
    critic3: { providerConnectionId: '', modelId: '' },
    synthesizer: { providerConnectionId: '', modelId: '' },
    arbiter: { providerConnectionId: '', modelId: '' }
  });
  const [submitting, setSubmitting] = useState(false);
  const [runId, setRunId] = useState('');
  const [runStatus, setRunStatus] = useState('');
  const [runTask, setRunTask] = useState(null);
  const [teamResult, setTeamResult] = useState(null);
  const [events, setEvents] = useState([]);
  const [error, setError] = useState('');
  const [cancelling, setCancelling] = useState(false);

  const connectedProviders = useMemo(() => providers.filter((provider) =>
    provider.enabled && provider.serverConnectionId && provider.workspaceId === workspaceId && provider.status === 'connected'
  ), [providers, workspaceId]);

  useEffect(() => {
    if (!connectedProviders.length) return;
    const first = connectedProviders[0];
    const firstModel = (first.models || []).find((model) => model.enabled !== false && modelIdOf(model));
    const defaultValue = { providerConnectionId: first.serverConnectionId, modelId: modelIdOf(firstModel) };
    setRoles((previous) => {
      const next = { ...previous };
      for (const key of Object.keys(next)) {
        const selected = connectedProviders.find((provider) => provider.serverConnectionId === next[key].providerConnectionId);
        const validModel = selected?.models?.some((model) => model.enabled !== false && modelIdOf(model) === next[key].modelId);
        if (!selected || !validModel) next[key] = defaultValue;
      }
      return next;
    });
  }, [connectedProviders]);

  const updateRole = (role, value) => setRoles((previous) => ({ ...previous, [role]: value }));

  const pollRun = useCallback(async (id, signal) => {
    const response = await fetch('/api/v1/runs/' + encodeURIComponent(id) + '?workspaceId=' + encodeURIComponent(workspaceId), {
      credentials: 'include', signal
    });
    const data = await readApi(response);
    const task = (data.tasks || []).find((item) => item.task_key === 'agent_team') || data.tasks?.[0] || null;
    setRunStatus(data.run?.status || '');
    setRunTask(task);
    setTeamResult(task?.result?.agentTeam ? { ...task.result.agentTeam, context: task.result.context || null, handoff: task.result.handoff || null } : null);
    return data.run?.status || '';
  }, [workspaceId]);

  useEffect(() => {
    if (!runId || !workspaceId) return undefined;
    const controller = new AbortController();
    let timer = null;
    let active = true;
    const poll = async () => {
      try {
        const status = await pollRun(runId, controller.signal);
        if (!active || ['completed', 'failed', 'cancelled'].includes(status)) return;
      } catch (err) {
        if (active && err.name !== 'AbortError') setError(err.message || 'Unable to refresh the team run.');
      }
      if (active) timer = setTimeout(poll, 1800);
    };
    void poll();
    return () => { active = false; controller.abort(); if (timer) clearTimeout(timer); };
  }, [runId, workspaceId, pollRun]);

  useEffect(() => {
    if (!runId || !workspaceId || ['completed', 'failed', 'cancelled'].includes(runStatus) || typeof EventSource === 'undefined') return undefined;
    const url = '/api/v1/runs/' + encodeURIComponent(runId) + '/events?workspaceId=' + encodeURIComponent(workspaceId);
    const source = new EventSource(url, { withCredentials: true });
    source.addEventListener('run_event', (event) => {
      try {
        const item = JSON.parse(event.data);
        setEvents((previous) => [...previous, item].slice(-24));
      } catch { /* Ignore malformed progress events. */ }
    });
    source.onerror = () => source.close();
    return () => source.close();
  }, [runId, workspaceId, runStatus]);

  const startTeamRun = async () => {
    if (!authUser || !/^[0-9a-f-]{36}$/i.test(workspaceId || '')) {
      setError('Sign in to a connected K.E.Y workspace before starting a team run.');
      return;
    }
    if (!objective.trim()) { setError('Enter an objective for the agent team.'); return; }
    if (!connectedProviders.length) { setError('Connect at least one provider and enable a model first.'); return; }
    const selectedRoles = ['planner', 'executor', 'synthesizer', 'arbiter', ...Array.from({ length: criticCount }, (_, index) => 'critic' + (index + 1))];
    for (const role of selectedRoles) {
      if (!roles[role]?.providerConnectionId || !roles[role]?.modelId) {
        setError('Select a connected provider and model for every active team role.');
        return;
      }
    }
    const member = (key, label) => ({
      providerConnectionId: roles[key].providerConnectionId,
      modelId: roles[key].modelId,
      instructions: 'Act only as the ' + label + '. Use evidence, state uncertainty, and follow K.E.Y platform rules.'
    });
    const agentTeam = {
      planner: member('planner', 'Planner'),
      executor: member('executor', 'Executor'),
      critics: Array.from({ length: criticCount }, (_, index) => member('critic' + (index + 1), 'Critic')),
      synthesizer: member('synthesizer', 'Synthesizer'),
      arbiter: member('arbiter', 'Arbiter'),
      maxRounds,
      sharedContext: sharedContext.trim()
    };
    setSubmitting(true);
    setError('');
    setEvents([]);
    setRunTask(null);
    setTeamResult(null);
    setRunId('');
    setRunStatus('submitting');
    try {
      const idempotencyKey = 'team-' + (globalThis.crypto?.randomUUID?.() || Date.now() + '-' + Math.random().toString(16).slice(2));
      const response = await fetch('/api/v1/runs', {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
        body: JSON.stringify({
          workspaceId,
          projectId: /^[0-9a-f-]{36}$/i.test(projectId || '') ? projectId : null,
          objective: objective.trim(),
          concurrency: 1,
          idempotencyKey,
          tasks: [{
            key: 'agent_team',
            assignedAgentId: assignedAgentId || null,
            title: objective.trim().slice(0, 200),
            instructions: objective.trim(),
            providerConnectionId: agentTeam.planner.providerConnectionId,
            modelId: agentTeam.planner.modelId,
            input: { taskType: 'agent_team', agentTeam }
          }]
        })
      });
      const data = await readApi(response);
      setRunId(data.run.id);
      setRunStatus(data.run.status || 'queued');
      showToast('Agent team run queued.', 'success');
    } catch (err) {
      setRunStatus('failed');
      setError(err.message || 'Unable to start the agent team.');
      showToast(err.message || 'Unable to start the agent team.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const cancelRun = async () => {
    if (!runId || cancelling) return;
    setCancelling(true);
    try {
      const response = await fetch('/api/v1/runs/' + encodeURIComponent(runId) + '/cancel', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId })
      });
      await readApi(response);
      setRunStatus('cancelled');
      showToast('Agent team run cancelled.', 'success');
    } catch (err) {
      setError(err.message || 'Unable to cancel this run.');
    } finally {
      setCancelling(false);
    }
  };

  const resetRun = () => {
    setRunId('');
    setRunStatus('');
    setRunTask(null);
    setTeamResult(null);
    setEvents([]);
    setError('');
  };

  const terminal = ['completed', 'failed', 'cancelled'].includes(runStatus);
  const consensus = teamResult?.consensus;

  return (
    <div className="key-team-builder h-full min-h-0 overflow-y-auto bg-slate-50">
      <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-5">
        <header className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-2 text-[10px] uppercase tracking-widest font-semibold text-blue-700"><Bot className="w-3.5 h-3.5" /> Compound DAG node</div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-950 mt-1">Agent Teams</h1>
            <p className="text-sm text-slate-500 mt-1 max-w-2xl">Configure a Planner, Executor, independent Critics, Synthesizer and conditional Arbiter. The team runs as one task inside K.E.Y’s existing DAG worker.</p>
          </div>
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-800"><ShieldCheck className="w-4 h-4" /> Workspace-scoped provider access</div>
        </header>

        {!connectedProviders.length && <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 flex items-start gap-2"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />Connect a provider and enable at least one model in Providers & Models before configuring a team.</div>}

        <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3">
          <div><h2 className="text-sm font-semibold text-slate-900">Objective and shared context</h2><p className="text-xs text-slate-500 mt-1">Relevant project memories and the selected agent's active skills are retrieved automatically; this field adds bounded per-run context.</p></div>
          <label className="block space-y-1"><span className="text-xs font-semibold text-slate-700">What should the team accomplish?</span><textarea value={objective} onChange={(event) => setObjective(event.target.value)} rows={3} maxLength={8000} placeholder="Describe the task, desired output and acceptance criteria…" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm leading-relaxed" /></label>
          <label className="block space-y-1"><span className="text-xs font-semibold text-slate-700">Additional shared context (optional)</span><textarea value={sharedContext} onChange={(event) => setSharedContext(event.target.value)} rows={2} maxLength={8000} placeholder="Constraints, project facts, reference notes…" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm leading-relaxed" /></label>
          <label className="block space-y-1"><span className="text-xs font-semibold text-slate-700">Shared Agent Skill profile (optional)</span><select value={assignedAgentId} onChange={(event) => setAssignedAgentId(event.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"><option value="">No assigned skill profile</option>{agents.filter((agent) => agent.enabled && /^[0-9a-f-]{36}$/i.test(agent.id || '')).map((agent) => <option key={agent.id} value={agent.id}>{agent.name || agent.role || 'Workspace agent'}</option>)}</select><span className="text-[10px] text-slate-500">The selected agent’s active workspace skills are shared with all team roles.</span></label>
          <p className="text-[10px] text-slate-500">{/^[0-9a-f-]{36}$/i.test(projectId || '') ? 'Project memory and previous safe handoffs will be retrieved for this run.' : 'Select a project in the workspace to enable project memory retrieval and handoff persistence.'}</p>
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-xs text-slate-700"><span className="font-semibold">Critics</span><select value={criticCount} onChange={(event) => setCriticCount(Number(event.target.value))} className="rounded-lg border border-slate-200 bg-white px-2 py-2"><option value={1}>1</option><option value={2}>2</option><option value={3}>3</option></select></label>
            <label className="flex items-center gap-2 text-xs text-slate-700"><span className="font-semibold">Revision rounds</span><select value={maxRounds} onChange={(event) => setMaxRounds(Number(event.target.value))} className="rounded-lg border border-slate-200 bg-white px-2 py-2"><option value={0}>0</option><option value={1}>1</option><option value={2}>2</option></select></label>
            <span className="text-[10px] text-slate-500">Up to 16 provider calls per run.</span>
          </div>
        </section>

        <section className="space-y-3">
          <div><h2 className="text-sm font-semibold text-slate-900">Team roles</h2><p className="text-xs text-slate-500 mt-1">Each role can use a different connected provider and model. The Arbiter runs only when consensus is unresolved.</p></div>
          <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3">
            {ROLE_DEFINITIONS.slice(0, 2).map((role) => <RoleCard key={role.id} {...role} providers={connectedProviders} value={roles[role.id]} onChange={(value) => updateRole(role.id, value)} />)}
            {Array.from({ length: criticCount }, (_, index) => <RoleCard key={'critic' + index} role={'critic' + index} label={'Critic ' + (index + 1)} description="Independently challenges evidence, assumptions and validation." providers={connectedProviders} value={roles['critic' + (index + 1)]} onChange={(value) => updateRole('critic' + (index + 1), value)} />)}
            {ROLE_DEFINITIONS.slice(2).map((role) => <RoleCard key={role.id} {...role} providers={connectedProviders} value={roles[role.id]} onChange={(value) => updateRole(role.id, value)} />)}
          </div>
        </section>

        {error && <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</div>}

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void startTeamRun()} disabled={submitting || !connectedProviders.length || Boolean(runId)} className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"><Play className="w-4 h-4" />{submitting ? 'Queueing team…' : 'Start team run'}</button>
          {runId && !terminal && <button type="button" onClick={() => void cancelRun()} disabled={cancelling} className="inline-flex items-center gap-2 rounded-xl border border-rose-200 bg-white px-4 py-3 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"><X className="w-4 h-4" />{cancelling ? 'Cancelling…' : 'Cancel run'}</button>}
          {runId && terminal && <button type="button" onClick={resetRun} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-700"><RefreshCw className="w-4 h-4" />New team run</button>}
          {runId && <span className="text-[11px] text-slate-500 font-mono">Run {runId.slice(0, 8)}</span>}
        </div>

        {runId && (
          <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><h2 className="text-sm font-semibold text-slate-900">Execution status</h2><p className="text-xs text-slate-500 mt-1">Progress is reported by the existing run event stream.</p></div>
              <span className={'rounded-full px-2.5 py-1 text-[11px] font-semibold ' + (runStatus === 'completed' ? 'bg-emerald-50 text-emerald-800' : runStatus === 'failed' || runStatus === 'cancelled' ? 'bg-rose-50 text-rose-800' : 'bg-blue-50 text-blue-800')}>{runStatus || 'queued'}</span>
            </div>
            <div className="space-y-2">
              {events.slice(-12).map((event) => <div key={event.id} className="flex items-start gap-2 text-xs text-slate-600"><Clock className="w-3.5 h-3.5 mt-0.5 shrink-0 text-slate-400" /><span>{event.message}</span></div>)}
              {!events.length && !terminal && <div className="flex items-center gap-2 text-xs text-slate-500"><Loader2 className="w-3.5 h-3.5 animate-spin" />Waiting for team progress events…</div>}
            </div>
            {runTask?.status === 'failed' && <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">The team task failed. Check the run details and provider configuration before retrying.</div>}
            {teamResult && (
              <>
                {teamResult.context && <p className="text-[10px] text-slate-500">Final synthesis context: {teamResult.context.includedItems} included · {teamResult.context.omittedItems} omitted · {teamResult.context.truncatedItems} partial · ~{teamResult.context.estimatedTokens} tokens.</p>}
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-slate-700">Consensus</span>
                  <span className={'rounded-full px-2 py-1 text-[10px] font-semibold ' + (consensus?.reached ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900')}>{consensus?.reached ? 'Reached' : 'Unresolved — arbitrated'}</span>
                  <span className="text-[10px] text-slate-500">{teamResult.calls?.length || 0} provider calls</span>
                </div>
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {(teamResult.calls || []).map((call) => <div key={call.callIndex} className="rounded-lg border border-slate-200 bg-slate-50 p-2"><p className="text-xs font-semibold text-slate-800">{call.role}</p><p className="text-[10px] text-slate-500">{call.provider || 'Provider'} · {call.model || 'Model'}</p><p className="text-[10px] font-mono text-slate-500 mt-1">{Number.isFinite(call.inputTokens) ? call.inputTokens.toLocaleString() : '—'} in · {Number.isFinite(call.outputTokens) ? call.outputTokens.toLocaleString() : '—'} out</p><p className="text-[10px] text-slate-500 mt-1">Context: {call.context?.includedItems ?? 0} included · {call.context?.omittedItems ?? 0} omitted</p></div>)}
                </div>
                {(teamResult.rounds || []).map((round) => (
                  <div key={round.round} className="rounded-xl border border-slate-200 p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2"><h3 className="text-xs font-semibold text-slate-800">Review round {round.round + 1}</h3><span className="text-[10px] text-slate-500">{round.consensus?.acceptedVotes || 0}/{round.consensus?.totalReviews || 0} accepted · {round.consensus?.blockingReviews || 0} blocking</span></div>
                    {(round.reviews || []).map((review, index) => (
                      <div key={index} className="text-[11px] text-slate-600">
                        <span className="font-semibold text-slate-700">Critic {index + 1}: </span>{review.verdict === 'accept' && !review.blocking ? 'Accepted' : 'Requested revision'}
                        {[...(review.objections || []), ...(review.evidenceGaps || []).map((gap) => 'Evidence gap: ' + gap)].map((item, itemIndex) => <p key={itemIndex} className="ml-3 mt-1 text-slate-500">• {item}</p>)}
                      </div>
                    ))}
                  </div>
                ))}
              </>
            )}
            {runTask?.result?.text && <div className="space-y-2"><h3 className="text-xs font-semibold text-slate-800">Final synthesized output</h3><pre className="whitespace-pre-wrap break-words rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-800">{runTask.result.text}</pre></div>}
          </section>
        )}
      </div>
    </div>
  );
}
