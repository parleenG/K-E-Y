import React, { useCallback, useEffect, useState } from 'react';
import {
  Search, Star, GitFork, ExternalLink, BookOpen, Download, ShieldCheck, AlertTriangle,
  ChevronLeft, ChevronRight, Loader2, Puzzle, Server, Sparkles, Plug, X, Library,
  Trash2, CheckCircle2, FileText, RefreshCw
} from 'lucide-react';

const CATEGORIES = [
  { id: 'all', label: 'Explore all', icon: Search },
  { id: 'skills', label: 'Agent skills', icon: Sparkles },
  { id: 'mcp', label: 'MCP servers', icon: Server },
  { id: 'plugins', label: 'Plugins', icon: Puzzle },
  { id: 'integrations', label: 'Integrations', icon: Plug }
];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const formatCount = (value = 0) => new Intl.NumberFormat(undefined, { notation: value > 9999 ? 'compact' : 'standard' }).format(value);
const categoryFor = (repo, selected) => {
  const text = [repo.name, repo.description, ...(repo.topics || [])].join(' ').toLowerCase();
  if (selected !== 'all') return selected;
  if (/skill\.md|agent.skill|agent-skills/.test(text)) return 'skills';
  if (/mcp|model.context.protocol/.test(text)) return 'mcp';
  if (/plugin/.test(text)) return 'plugins';
  return 'integrations';
};
async function readApiResponse(response) {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body?.error?.message || 'Request failed (HTTP ' + response.status + ').');
  return body;
}

function InstallGuide({ repo, category, onClose }) {
  const mcp = category === 'mcp';
  const steps = mcp
    ? [
        'Open the repository and identify whether it provides a remote Streamable HTTP endpoint or only a local stdio process.',
        'Review its publisher, release history, license, package scripts, dependencies, network destinations and requested permissions.',
        'Pin a reviewed release or commit. Never run an install script or downloaded binary just because a repository appears in search results.',
        'A remote MCP connection requires an authenticated endpoint and a separate permission review. Do not paste secrets into repository files or browser storage.',
        'K.E.Y discovery does not currently execute local MCP servers from GitHub repositories. Use only a separately approved, supported connection flow.'
      ]
    : [
        'Read the repository README, release notes, license and supported platform instructions.',
        'Check the publisher, maintenance activity, dependencies, required permissions and network access.',
        'Review the installation steps before connecting anything to K.E.Y. A GitHub repository is not automatically a compatible extension.',
        'Store credentials only through K.E.Y’s secure credential flow; never add them to repository files or browser storage.',
        'Run only reviewed verification steps in an isolated environment. Remove the extension if its behavior differs from its documentation.'
      ];
  return (
    <div className="fixed inset-0 z-[90] bg-slate-950/55 backdrop-blur-sm flex items-center justify-center p-3" role="dialog" aria-modal="true" aria-label="Extension setup guide">
      <div className="w-full max-w-2xl max-h-[88vh] overflow-y-auto rounded-2xl bg-white border border-slate-200 shadow-2xl">
        <div className="sticky top-0 z-10 bg-white/95 backdrop-blur border-b border-slate-100 p-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-widest font-semibold text-blue-600">K.E.Y setup assistant</p>
            <h2 className="text-lg font-semibold text-slate-900 mt-1">Setup guide · {repo.full_name}</h2>
            <p className="text-xs text-slate-500 mt-1">{mcp ? 'MCP server · manual review' : 'Plugin or integration · manual review'}</p>
          </div>
          <button onClick={onClose} className="p-2 rounded-lg hover:bg-slate-100 text-slate-500" aria-label="Close guide"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-4 space-y-4">
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 flex gap-2 text-amber-900">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <p className="text-xs leading-relaxed">{mcp ? 'A local MCP server runs with the privileges of its host process. K.E.Y will not execute code from this repository.' : 'Discovery is not an endorsement. Review the source and permissions before using third-party software.'}</p>
          </div>
          <ol className="space-y-3">
            {steps.map((step, index) => (
              <li key={step} className="flex gap-3">
                <span className="w-7 h-7 shrink-0 rounded-full bg-blue-50 text-blue-700 text-xs font-semibold flex items-center justify-center">{index + 1}</span>
                <p className="text-sm leading-relaxed text-slate-700 pt-1">{step}</p>
              </li>
            ))}
          </ol>
          <a href={repo.html_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-sm font-medium text-blue-700 hover:underline">Open source repository <ExternalLink className="w-3.5 h-3.5" /></a>
        </div>
      </div>
    </div>
  );
}

function SkillInspectionModal({ inspection, loading, error, reviewed, onReview, onSave, savingPath, onClose, canSave }) {
  return (
    <div className="fixed inset-0 z-[95] bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-3" role="dialog" aria-modal="true" aria-label="Review Agent Skills">
      <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white border border-slate-200 shadow-2xl">
        <div className="sticky top-0 z-10 bg-white/95 backdrop-blur border-b border-slate-100 p-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-widest font-semibold text-blue-600">Verified manifest inspection</p>
            <h2 className="text-lg font-semibold text-slate-900 mt-1">{inspection?.repository || 'Inspecting repository'}</h2>
            {inspection?.commitSha && <p className="text-[11px] text-slate-500 mt-1 font-mono">Pinned commit {inspection.commitSha.slice(0, 12)}</p>}
          </div>
          <button onClick={onClose} className="p-2 rounded-lg hover:bg-slate-100 text-slate-500" aria-label="Close inspection"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-4 space-y-4">
          {loading && <div className="py-10 flex items-center justify-center gap-2 text-sm text-slate-500"><Loader2 className="w-4 h-4 animate-spin" /> Inspecting SKILL.md manifests and verifying digests…</div>}
          {error && <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
          {!loading && inspection && (
            <>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span><strong>License:</strong> {inspection.license?.spdxId || 'Not declared / unknown'}</span>
                <span><strong>Branch:</strong> {inspection.defaultBranch}</span>
                <a href={inspection.repositoryUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-blue-700">Source <ExternalLink className="w-3 h-3" /></a>
              </div>
              <div className="rounded-xl border border-blue-100 bg-blue-50 p-3 text-xs text-blue-900">
                Only the reviewed SKILL.md file is saved. Repository scripts, binaries and supporting files are not executed or installed. Saving a skill does not automatically activate it for agents.
              </div>
              {inspection.skills.length === 0 && <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">No valid Agent Skills were found in this repository.</div>}
              {inspection.skills.map((skill) => (
                <article key={skill.path} className="rounded-xl border border-slate-200 p-3 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-slate-900">{skill.name}</h3>
                      <p className="text-xs text-slate-600 mt-1">{skill.description}</p>
                      <p className="text-[10px] font-mono text-slate-400 mt-2 break-all">{skill.path}</p>
                    </div>
                    <span className="shrink-0 rounded-full bg-emerald-50 text-emerald-700 px-2 py-1 text-[10px]">Manifest valid</span>
                  </div>
                  <details className="rounded-lg bg-slate-50 border border-slate-100 p-2">
                    <summary className="cursor-pointer text-xs font-medium text-slate-700">Review SKILL.md preview ({skill.byteLength.toLocaleString()} bytes)</summary>
                    <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap break-words text-[10px] leading-relaxed text-slate-600">{skill.preview}{skill.previewTruncated ? '\n… preview truncated; open the repository to review the full file.' : ''}</pre>
                  </details>
                  <p className="text-[10px] text-slate-400 break-all">SHA-256: {skill.manifestSha256}</p>
                  {!canSave && <p className="text-xs text-amber-700">Sign in to a workspace as an owner or admin to save skills.</p>}
                  <label className="flex items-start gap-2 text-xs text-slate-600">
                    <input type="checkbox" checked={Boolean(reviewed[skill.path])} onChange={(event) => onReview(skill.path, event.target.checked)} disabled={!canSave || savingPath === skill.path} className="mt-0.5" />
                    I reviewed this skill and its source. Save only this pinned SKILL.md; do not execute repository code.
                  </label>
                  <button onClick={() => onSave(skill)} disabled={!canSave || !reviewed[skill.path] || savingPath === skill.path} className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-xs font-semibold">
                    {savingPath === skill.path ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                    Save to workspace library
                  </button>
                </article>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function ExtensionsMarketplace({ workspaceId, authUser }) {
  const [view, setView] = useState('discover');
  const [category, setCategory] = useState('all');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [repositories, setRepositories] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [guide, setGuide] = useState(null);
  const [sort, setSort] = useState('stars');
  const [inspection, setInspection] = useState(null);
  const [inspectionLoading, setInspectionLoading] = useState(false);
  const [inspectionError, setInspectionError] = useState('');
  const [reviewed, setReviewed] = useState({});
  const [savingPath, setSavingPath] = useState('');
  const [installedSkills, setInstalledSkills] = useState([]);
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [libraryError, setLibraryError] = useState('');
  const [removingId, setRemovingId] = useState('');
  const [confirmRemoveId, setConfirmRemoveId] = useState('');
  const [notice, setNotice] = useState('');
  const [agentOptions, setAgentOptions] = useState([]);
  const [agentOptionsLoading, setAgentOptionsLoading] = useState(false);
  const [assigningSkill, setAssigningSkill] = useState(null);
  const [selectedAgentId, setSelectedAgentId] = useState('');
  const [assignmentConfirmed, setAssignmentConfirmed] = useState(false);
  const [assignmentSaving, setAssignmentSaving] = useState(false);
  const [assignmentError, setAssignmentError] = useState('');
  const [pendingUnassign, setPendingUnassign] = useState(null);
  const [unassigning, setUnassigning] = useState(false);
  const canSave = Boolean(authUser?.id && UUID.test(workspaceId || ''));

  const loadRepositories = useCallback(async (signal) => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ q: query.trim(), category, sort, page: String(page) });
      const response = await fetch('/api/v1/extensions/github/search?' + params.toString(), {
        headers: { Accept: 'application/json' },
        signal
      });
      const data = await readApiResponse(response);
      setRepositories(Array.isArray(data.items) ? data.items : []);
    } catch (err) {
      if (err.name !== 'AbortError') {
        setRepositories([]);
        setError(err.message || 'Unable to search GitHub right now.');
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [category, query, sort, page]);

  const loadInstalledSkills = useCallback(async () => {
    if (!canSave) {
      setInstalledSkills([]);
      return;
    }
    setLibraryLoading(true);
    setLibraryError('');
    try {
      const params = new URLSearchParams({ workspaceId });
      const response = await fetch('/api/v1/extensions/installed?' + params.toString(), { credentials: 'include' });
      const data = await readApiResponse(response);
      setInstalledSkills(Array.isArray(data.extensions) ? data.extensions : []);
    } catch (err) {
      setLibraryError(err.message || 'Unable to load saved skills.');
    } finally {
      setLibraryLoading(false);
    }
  }, [canSave, workspaceId]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => loadRepositories(controller.signal), 350);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [loadRepositories]);

  useEffect(() => {
    if (view === 'library') void loadInstalledSkills();
  }, [view, loadInstalledSkills]);

  const changeCategory = (id) => { setCategory(id); setPage(1); setQuery(''); };
  const resetSearch = () => { setQuery(''); setPage(1); };

  const inspectSkills = async (repo) => {
    const [owner, name] = String(repo.full_name || '').split('/');
    if (!owner || !name) return;
    setInspection(null);
    setInspectionError('');
    setReviewed({});
    setInspectionLoading(true);
    try {
      const response = await fetch('/api/v1/extensions/github/' + encodeURIComponent(owner) + '/' + encodeURIComponent(name) + '/skills');
      const data = await readApiResponse(response);
      setInspection(data);
    } catch (err) {
      setInspectionError(err.message || 'Unable to inspect this repository.');
    } finally {
      setInspectionLoading(false);
    }
  };

  const saveSkill = async (skill) => {
    if (!canSave || !inspection) return;
    setSavingPath(skill.path);
    setNotice('');
    try {
      const response = await fetch('/api/v1/extensions/skills/install', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId,
          repositoryFullName: inspection.repository,
          commitSha: inspection.commitSha,
          skillPath: skill.path,
          manifestSha256: skill.manifestSha256,
          confirmed: true
        })
      });
      await readApiResponse(response);
      setReviewed((previous) => ({ ...previous, [skill.path]: false }));
      setNotice('Saved ' + skill.name + ' to your workspace library. It is not automatically activated for agents.');
      await loadInstalledSkills();
    } catch (err) {
      setInspectionError(err.message || 'Unable to save this skill.');
    } finally {
      setSavingPath('');
    }
  };

  const openAssignDialog = async (skill) => {
    setAssigningSkill(skill);
    setSelectedAgentId('');
    setAssignmentConfirmed(false);
    setAssignmentError('');
    setAgentOptionsLoading(true);
    try {
      const params = new URLSearchParams({ workspaceId });
      const response = await fetch('/api/v1/workspace/agents?' + params.toString(), { credentials: 'include' });
      const data = await readApiResponse(response);
      setAgentOptions(Array.isArray(data.agents) ? data.agents.filter((agent) => !['disabled', 'archived'].includes(agent.status)) : []);
    } catch (err) {
      setAssignmentError(err.message || 'Unable to load workspace agents.');
      setAgentOptions([]);
    } finally {
      setAgentOptionsLoading(false);
    }
  };

  const assignSkillToAgent = async () => {
    if (!assigningSkill || !selectedAgentId || !assignmentConfirmed) return;
    setAssignmentSaving(true);
    setAssignmentError('');
    try {
      const response = await fetch('/api/v1/extensions/agents/' + encodeURIComponent(selectedAgentId) + '/skills', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId, extensionId: assigningSkill.id, confirmed: true })
      });
      await readApiResponse(response);
      setNotice('Assigned ' + assigningSkill.name + ' to the selected agent. The skill applies only to that agent’s future tasks.');
      setAssigningSkill(null);
      await loadInstalledSkills();
    } catch (err) {
      setAssignmentError(err.message || 'Unable to assign this skill.');
    } finally {
      setAssignmentSaving(false);
    }
  };

  const unassignSkillFromAgent = async () => {
    if (!pendingUnassign) return;
    setUnassigning(true);
    setLibraryError('');
    try {
      const response = await fetch('/api/v1/extensions/agents/' + encodeURIComponent(pendingUnassign.agentId) + '/skills/' + encodeURIComponent(pendingUnassign.skillId), {
        method: 'DELETE',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId, confirmed: true })
      });
      await readApiResponse(response);
      setPendingUnassign(null);
      await loadInstalledSkills();
    } catch (err) {
      setLibraryError(err.message || 'Unable to unassign this skill.');
    } finally {
      setUnassigning(false);
    }
  };

  const removeSkill = async (id) => {
    setRemovingId(id);
    setLibraryError('');
    try {
      const response = await fetch('/api/v1/extensions/installed/' + encodeURIComponent(id), {
        method: 'DELETE',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId, confirmed: true })
      });
      await readApiResponse(response);
      setInstalledSkills((previous) => previous.filter((item) => item.id !== id));
      setConfirmRemoveId('');
    } catch (err) {
      setLibraryError(err.message || 'Unable to remove this saved skill.');
    } finally {
      setRemovingId('');
    }
  };

  return (
    <div className="key-integrations key-extensions h-full min-h-0 overflow-y-auto bg-slate-50">
      {assigningSkill && (
        <div className="fixed inset-0 z-[96] bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-3" role="dialog" aria-modal="true" aria-label="Assign skill to agent">
          <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl p-4 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div><p className="text-[10px] uppercase tracking-widest font-semibold text-blue-600">Agent skill activation</p><h2 className="text-lg font-semibold text-slate-900 mt-1">Assign {assigningSkill.name}</h2><p className="text-xs text-slate-500 mt-1">Only tasks assigned to the selected agent will receive this skill.</p></div>
              <button onClick={() => setAssigningSkill(null)} className="p-2 rounded-lg hover:bg-slate-100 text-slate-500" aria-label="Close assignment"><X className="w-4 h-4" /></button>
            </div>
            <div className="rounded-xl border border-blue-100 bg-blue-50 p-3 text-xs text-blue-900">K.E.Y loads only the pinned SKILL.md text. It never executes scripts or binaries. A maximum of 3 skills and 24 KB of skill instructions can be active per agent.</div>
            {agentOptionsLoading ? <div className="py-6 flex items-center justify-center gap-2 text-sm text-slate-500"><Loader2 className="w-4 h-4 animate-spin" /> Loading workspace agents…</div> : (
              <label className="block space-y-1"><span className="text-xs font-semibold text-slate-700">Choose an agent</span><select value={selectedAgentId} onChange={(event) => setSelectedAgentId(event.target.value)} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm"><option value="">Select an agent…</option>{agentOptions.filter((agent) => !(assigningSkill.assigned_agents || []).some((assigned) => assigned.agentId === agent.id)).map((agent) => <option key={agent.id} value={agent.id}>{agent.name || agent.id}</option>)}</select></label>
            )}
            {agentOptions.length === 0 && !agentOptionsLoading && <p className="text-xs text-amber-700">No available agents were found in this workspace.</p>}
            <label className="flex items-start gap-2 text-xs text-slate-600"><input type="checkbox" checked={assignmentConfirmed} onChange={(event) => setAssignmentConfirmed(event.target.checked)} className="mt-0.5" /> I reviewed this skill and confirm it may guide tasks assigned to this agent, within K.E.Y’s platform and safety rules.</label>
            {assignmentError && <p className="rounded-lg bg-rose-50 border border-rose-200 p-2 text-xs text-rose-700">{assignmentError}</p>}
            <div className="flex justify-end gap-2"><button onClick={() => setAssigningSkill(null)} className="px-3 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600">Cancel</button><button onClick={() => void assignSkillToAgent()} disabled={!selectedAgentId || !assignmentConfirmed || assignmentSaving || agentOptionsLoading} className="px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-xs font-semibold text-white">{assignmentSaving ? 'Assigning…' : 'Confirm assignment'}</button></div>
          </div>
        </div>
      )}
      {guide && <InstallGuide repo={guide.repo} category={guide.category} onClose={() => setGuide(null)} />}
      {(inspection || inspectionLoading || inspectionError) && (
        <SkillInspectionModal
          inspection={inspection}
          loading={inspectionLoading}
          error={inspectionError}
          reviewed={reviewed}
          onReview={(path, checked) => setReviewed((previous) => ({ ...previous, [path]: checked }))}
          onSave={saveSkill}
          savingPath={savingPath}
          onClose={() => { setInspection(null); setInspectionError(''); setInspectionLoading(false); }}
          canSave={canSave}
        />
      )}
      <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-5">
        <header className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-2 text-[10px] uppercase tracking-widest font-semibold text-blue-700"><Puzzle className="w-3.5 h-3.5" /> Extensions ecosystem</div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-950 mt-1">Skills, Plugins & MCP</h1>
            <p className="text-sm text-slate-500 mt-1 max-w-2xl">Discover GitHub extensions, inspect Agent Skill manifests and save reviewed skills to your workspace.</p>
          </div>
          <div className="text-[11px] text-slate-500 flex items-center gap-2"><ShieldCheck className="w-4 h-4 text-emerald-600" /> Pinned source · manifest validation · no auto-execution</div>
        </header>

        <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
          <button onClick={() => setView('discover')} className={'inline-flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold ' + (view === 'discover' ? 'bg-blue-600 text-white' : 'bg-white border border-slate-200 text-slate-600')}><Search className="w-3.5 h-3.5" /> Discover</button>
          <button onClick={() => setView('library')} className={'inline-flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold ' + (view === 'library' ? 'bg-blue-600 text-white' : 'bg-white border border-slate-200 text-slate-600')}><Library className="w-3.5 h-3.5" /> My Skills Library <span className="rounded-full bg-black/10 px-1.5 py-0.5">{installedSkills.length}</span></button>
        </div>

        {notice && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800 flex items-start gap-2"><CheckCircle2 className="w-4 h-4 shrink-0" />{notice}</div>}

        {view === 'discover' && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {CATEGORIES.map((item) => {
                const Icon = item.icon;
                return <button key={item.id} onClick={() => changeCategory(item.id)} className={'rounded-xl border px-3 py-3 text-left transition ' + (category === item.id ? 'border-blue-200 bg-blue-50 text-blue-800 shadow-sm' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300')}>
                  <Icon className="w-4 h-4 mb-2" /><span className="text-xs font-semibold">{item.label}</span>
                </button>;
              })}
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <div className="flex-1 relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} placeholder="Search GitHub repositories, skills, MCP servers..." className="w-full pl-9 pr-3 py-3 rounded-xl border border-slate-200 bg-white text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100" />
              </div>
              <select value={sort} onChange={(event) => { setSort(event.target.value); setPage(1); }} className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm text-slate-700">
                <option value="stars">Most stars</option><option value="updated">Recently updated</option><option value="forks">Most forks</option>
              </select>
              <button onClick={resetSearch} className="px-4 py-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-600 hover:bg-slate-100">Reset</button>
            </div>

            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>{loading ? 'Searching GitHub…' : repositories.length + ' repositories on this page'}</span>
              <span>Public GitHub search · Page {page}</span>
            </div>
            {error && <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
            {loading && repositories.length === 0 && <div className="py-14 flex items-center justify-center gap-2 text-sm text-slate-500"><Loader2 className="w-4 h-4 animate-spin" /> Searching public repositories</div>}
            {!loading && !error && repositories.length === 0 && <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center"><BookOpen className="w-7 h-7 text-slate-300 mx-auto mb-3" /><p className="text-sm font-medium text-slate-700">No repositories found</p><p className="text-xs text-slate-500 mt-1">Try a broader search or another category.</p></div>}

            <div className="grid md:grid-cols-2 gap-3">
              {repositories.map((repo) => {
                const kind = categoryFor(repo, category);
                return <article key={repo.id} className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-col gap-3 hover:border-slate-300 transition">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0"><p className="text-[10px] text-slate-400 font-mono truncate">{repo.full_name}</p><h3 className="text-sm font-semibold text-slate-900 mt-1 break-words">{repo.name}</h3></div>
                    <span className="shrink-0 text-[10px] uppercase tracking-wide rounded-full bg-slate-100 text-slate-600 px-2 py-1">{kind}</span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed line-clamp-3 min-h-10">{repo.description || 'No description provided by the repository owner.'}</p>
                  <div className="flex flex-wrap items-center gap-3 text-[10px] text-slate-500">
                    <span className="inline-flex items-center gap-1"><Star className="w-3 h-3" /> {formatCount(repo.stargazers_count)}</span>
                    <span className="inline-flex items-center gap-1"><GitFork className="w-3 h-3" /> {formatCount(repo.forks_count)}</span>
                    {repo.language && <span>{repo.language}</span>}
                    <span>Updated {new Date(repo.updated_at).toLocaleDateString()}</span>
                    <span>{repo.license?.spdx_id || 'License unknown'}</span>
                  </div>
                  <div className="flex flex-wrap gap-1">{(repo.topics || []).slice(0, 4).map((topic) => <span key={topic} className="rounded-md bg-slate-50 border border-slate-100 px-1.5 py-1 text-[9px] text-slate-500">{topic}</span>)}</div>
                  <div className="mt-auto pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                    <a href={repo.html_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-blue-700">View repository <ExternalLink className="w-3 h-3" /></a>
                    {kind === 'skills'
                      ? <button onClick={() => void inspectSkills(repo)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium"><FileText className="w-3.5 h-3.5" /> Inspect skills</button>
                      : <button onClick={() => setGuide({ repo, category: kind })} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium"><BookOpen className="w-3.5 h-3.5" /> Setup guide</button>}
                  </div>
                </article>;
              })}
            </div>

            <div className="flex items-center justify-between border-t border-slate-200 pt-4">
              <p className="text-[10px] text-slate-400">Discovery is not an endorsement. Installability is verified per skill manifest.</p>
              <div className="flex gap-2">
                <button disabled={page <= 1 || loading} onClick={() => setPage((value) => Math.max(1, value - 1))} className="p-2 rounded-lg border border-slate-200 bg-white disabled:opacity-40"><ChevronLeft className="w-4 h-4" /></button>
                <button disabled={repositories.length < 12 || loading} onClick={() => setPage((value) => value + 1)} className="p-2 rounded-lg border border-slate-200 bg-white disabled:opacity-40"><ChevronRight className="w-4 h-4" /></button>
              </div>
            </div>
          </>
        )}

        {view === 'library' && (
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3"><div><h2 className="text-lg font-semibold text-slate-900">Saved workspace skills</h2><p className="text-xs text-slate-500 mt-1">Pinned, digest-verified SKILL.md files saved by your workspace admins.</p></div><button onClick={() => void loadInstalledSkills()} disabled={libraryLoading} className="p-2 rounded-lg border border-slate-200 bg-white text-slate-600"><RefreshCw className={'w-4 h-4 ' + (libraryLoading ? 'animate-spin' : '')} /></button></div>
            {!canSave && <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">Sign in and select a connected workspace to view its saved skills.</div>}
            {libraryError && <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{libraryError}</div>}
            {libraryLoading && <div className="py-10 flex items-center justify-center gap-2 text-sm text-slate-500"><Loader2 className="w-4 h-4 animate-spin" /> Loading your library…</div>}
            {canSave && !libraryLoading && !libraryError && installedSkills.length === 0 && <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center"><Library className="w-7 h-7 text-slate-300 mx-auto mb-3" /><p className="text-sm font-medium text-slate-700">Your library is empty</p><p className="text-xs text-slate-500 mt-1">Inspect an Agent Skills repository and save a reviewed SKILL.md to get started.</p></div>}
            {installedSkills.map((skill) => (
              <article key={skill.id} className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2"><h3 className="text-sm font-semibold text-slate-900">{skill.name}</h3><span className="rounded-full bg-emerald-50 text-emerald-700 px-2 py-0.5 text-[10px]">{skill.status}</span></div>
                  <p className="text-xs text-slate-600 mt-1">{skill.description}</p>
                  <p className="text-[10px] text-slate-400 mt-2">{skill.repository_full_name} · {skill.license_spdx_id || 'License unknown'} · commit {String(skill.commit_sha).slice(0, 12)}</p>
                  <p className="text-[10px] font-mono text-slate-400 mt-1 break-all">{skill.manifest_path}</p>
                  <div className="flex flex-wrap items-center gap-2 mt-3">
                    {(skill.assigned_agents || []).map((agent) => <span key={agent.agentId} className="inline-flex items-center gap-1 rounded-full bg-blue-50 text-blue-800 px-2 py-1 text-[10px]">Assigned to {agent.agentName || 'agent'} <button onClick={() => setPendingUnassign({ skillId: skill.id, agentId: agent.agentId, agentName: agent.agentName })} className="font-bold hover:text-rose-700" aria-label={'Unassign from ' + (agent.agentName || 'agent')}>×</button></span>)}
                    <button onClick={() => void openAssignDialog(skill)} className="inline-flex items-center gap-1 px-2 py-1 rounded-full border border-blue-200 text-blue-700 hover:bg-blue-50 text-[10px] font-semibold">Assign to agent</button>
                  </div>
                  {pendingUnassign?.skillId === skill.id && <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 border border-amber-200 p-2"><span className="text-[10px] text-amber-900">Remove this skill from {pendingUnassign.agentName || 'the agent'}?</span><button onClick={() => void unassignSkillFromAgent()} disabled={unassigning} className="px-2 py-1 rounded bg-rose-600 text-white text-[10px]">{unassigning ? 'Removing…' : 'Confirm unassign'}</button><button onClick={() => setPendingUnassign(null)} className="px-2 py-1 rounded border border-slate-200 text-[10px]">Cancel</button></div>}
                </div>
                {confirmRemoveId === skill.id
                  ? <div className="flex items-center gap-2 shrink-0"><span className="text-[10px] text-rose-700">Remove this saved skill and unassign it from every agent?</span><button onClick={() => void removeSkill(skill.id)} disabled={removingId === skill.id} className="px-3 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold">{removingId === skill.id ? 'Removing…' : 'Confirm'}</button><button onClick={() => setConfirmRemoveId('')} className="px-3 py-2 rounded-lg border border-slate-200 text-xs">Cancel</button></div>
                  : <button onClick={() => setConfirmRemoveId(skill.id)} className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-semibold shrink-0"><Trash2 className="w-3.5 h-3.5" /> Remove</button>}
              </article>
            ))}
          </section>
        )}
      </div>
    </div>
  );
}
