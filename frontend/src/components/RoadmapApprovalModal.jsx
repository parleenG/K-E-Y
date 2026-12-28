import React, { useMemo, useState } from 'react';
import { Check, ChevronDown, Loader2, Play, X } from 'lucide-react';

export default function RoadmapApprovalModal({
  roadmap,
  agents = [],
  providers = [],
  onRouteChange,
  onApprove,
  onClose,
  busy = false
}) {
  const [savingTask, setSavingTask] = useState('');
  const [error, setError] = useState('');
  const [approving, setApproving] = useState(false);
  const tasks = (roadmap?.tasks || []).filter((task) => task.id !== '__objective_plan__');
  const options = useMemo(() => {
    const agentOptions = (agents || [])
      .filter((agent) => agent.enabled !== false && agent.providerConnectionId && agent.modelId)
      .map((agent) => {
        const provider = providers.find((item) => item.serverConnectionId === agent.providerConnectionId);
        return {
          value: agent.providerConnectionId + '::' + agent.modelId,
          label: (provider?.name || provider?.label || 'Connected provider') + ' · ' + agent.modelId,
          agent
        };
      });
    const providerOptions = (providers || [])
      .filter((provider) => provider.enabled !== false && provider.status === 'connected' && provider.serverConnectionId)
      .flatMap((provider) => (provider.models || [])
        .filter((model) => model.enabled !== false && (model.id || model.modelId))
        .map((model) => {
          const modelId = model.id || model.modelId;
          const agent = agentOptions.find((option) => option.value === provider.serverConnectionId + '::' + modelId)?.agent || {
            name: model.name || model.label || modelId
          };
          return {
            value: provider.serverConnectionId + '::' + modelId,
            label: (provider.name || provider.label || 'Connected provider') + ' · ' + (model.name || model.label || modelId),
            agent
          };
        }));
    return [...providerOptions, ...agentOptions]
      .filter((option, index, all) => all.findIndex((item) => item.value === option.value) === index);
  }, [agents, providers]);
  const pending = tasks.filter((task) => ['pending', 'ready'].includes(task.status)).length;
  const approved = ['queued', 'running', 'verifying'].includes(roadmap?.status);

  const changeRoute = async (task, value) => {
    setError('');
    setSavingTask(task.id);
    try {
      await onRouteChange(task, value);
    } catch (err) {
      setError(err.message || 'Could not update this task model.');
    } finally {
      setSavingTask('');
    }
  };

  const approve = async () => {
    setError('');
    setApproving(true);
    try {
      await onApprove();
    } catch (err) {
      setError(err.message || 'Could not start this roadmap.');
    } finally {
      setApproving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[120] bg-slate-950/45 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-5" role="presentation">
      <section role="dialog" aria-modal="true" aria-labelledby="key-roadmap-title" className="w-full sm:max-w-3xl max-h-[92dvh] overflow-hidden rounded-t-2xl sm:rounded-2xl bg-white shadow-2xl border border-slate-200 flex flex-col">
        <header className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="text-[11px] uppercase tracking-[.14em] font-semibold text-slate-500">K.E.Y · Execution roadmap</div>
            <h2 id="key-roadmap-title" className="text-lg font-semibold text-slate-900 mt-1">{approved ? 'Your run is in progress' : 'Review your execution plan'}</h2>
            <p className="text-sm text-slate-500 mt-1">{approved ? 'You can still change models for tasks that have not started.' : 'Choose a model for each task, or leave it on AUTO. Nothing executes until you approve.'}</p>
          </div>
          <button type="button" onClick={onClose} className="shrink-0 rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Close roadmap"><X className="w-4 h-4" /></button>
        </header>
        <div className="px-5 py-3 bg-slate-50 border-b border-slate-100 flex items-center justify-between gap-3 text-xs text-slate-600">
          <span>{tasks.length} tasks · dependency-aware execution</span>
          <span>{pending} not started</span>
        </div>
        <div className="overflow-y-auto p-4 sm:p-5 space-y-3">
          {tasks.map((task, index) => {
            const routeValue = task.input?.routingMode === 'manual' && task.assigned_provider_connection_id && task.input?.modelId
              ? task.assigned_provider_connection_id + '::' + task.input.modelId
              : 'auto';
            const locked = !['pending', 'ready'].includes(task.status);
            const currentOption = options.find((option) => option.value === routeValue);
            return (
              <article key={task.id || task.task_key} className="rounded-xl border border-slate-200 p-3 sm:p-4">
                <div className="flex items-start gap-3">
                  <div className="w-7 h-7 shrink-0 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center text-xs font-semibold">{index + 1}</div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-slate-900">{task.title}</h3>
                      <span className="text-[10px] rounded-full bg-slate-100 px-2 py-1 text-slate-500">{String(task.status || 'pending').replaceAll('_', ' ')}</span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">{(task.input?.requiredCapabilities || []).join(' · ') || 'General task'}{task.input?.complexity ? ' · ' + task.input.complexity + ' complexity' : ''}</p>
                    <p className="text-[11px] text-slate-400 mt-1">{task.dependencies?.length ? 'Depends on ' + task.dependencies.join(', ') : 'Ready to start immediately after approval'}</p>
                    <label className="block mt-3">
                      <span className="block text-[11px] font-medium text-slate-600 mb-1">Execution model</span>
                      <span className="relative block">
                        <select
                          aria-label={'Model for ' + task.title}
                          disabled={locked || savingTask === task.id || busy}
                          value={routeValue}
                          onChange={(event) => void changeRoute(task, event.target.value)}
                          className="w-full appearance-none rounded-lg border border-slate-200 bg-white py-2.5 pl-3 pr-9 text-xs text-slate-800 outline-none focus:border-slate-400 disabled:bg-slate-50 disabled:text-slate-400"
                        >
                          <option value="auto">AUTO · Best capability match</option>
                          {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                        </select>
                        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
                      </span>
                    </label>
                    {savingTask === task.id && <p className="mt-2 text-[11px] text-slate-500 flex items-center gap-1.5"><Loader2 className="w-3 h-3 animate-spin" /> Saving model assignment…</p>}
                    {locked && <p className="mt-2 text-[11px] text-slate-500">This task has started; its current model is locked to protect the active attempt.</p>}
                    {!locked && routeValue === 'auto' && <p className="mt-2 text-[11px] text-slate-500">Recommended: {task.input?.recommendedRoute?.modelId || task.input?.modelId || 'Best eligible connected model'} · AUTO can be changed at any time before this task starts.</p>}
                    {!locked && routeValue !== 'auto' && currentOption && <p className="mt-2 text-[11px] text-slate-500">Manual assignment · {currentOption.agent.name}</p>}
                    {!locked && routeValue !== 'auto' && task.input?.recommendedRoute?.agentTeam && <p className="mt-1 text-[11px] text-slate-500">This changes the task executor; the other specialist reviewers remain assigned. Switch back to AUTO to restore the full team recommendation.</p>}
                  </div>
                </div>
              </article>
            );
          })}
          {!options.length && <p className="text-xs text-amber-700 bg-amber-50 rounded-lg p-3">No model choices are loaded yet. AUTO will use K.E.Y’s recommendation. Open Providers & Models and use Discover Models on a connected provider to add manual choices.</p>}
          {error && <p role="alert" className="text-xs text-red-700 bg-red-50 rounded-lg p-3">{error}</p>}
        </div>
        <footer className="p-4 sm:px-5 border-t border-slate-100 flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-[11px] text-slate-500">{approved ? 'Changes apply only to tasks that have not started.' : 'You stay in control. Approving starts the task queue.'}</p>
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={onClose} className="px-3 py-2 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100">{approved ? 'Close' : 'Review later'}</button>
            {!approved && <button type="button" onClick={() => void approve()} disabled={approving || busy} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50">
              {approving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              Approve & start
            </button>}
          </div>
        </footer>
      </section>
    </div>
  );
}
