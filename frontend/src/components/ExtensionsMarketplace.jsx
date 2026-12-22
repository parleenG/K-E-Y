import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Search, Star, GitFork, ExternalLink, BookOpen, Download, ShieldCheck, AlertTriangle, ChevronLeft, ChevronRight, Loader2, Puzzle, Server, Sparkles, Plug, X } from 'lucide-react';

const CATEGORIES = [
  { id: 'all', label: 'Explore all', icon: Search, query: 'AI agent tools' },
  { id: 'skills', label: 'Agent skills', icon: Sparkles, query: 'agent skills SKILL.md' },
  { id: 'mcp', label: 'MCP servers', icon: Server, query: 'MCP server model context protocol' },
  { id: 'plugins', label: 'Plugins', icon: Puzzle, query: 'AI agent plugin' },
  { id: 'integrations', label: 'Integrations', icon: Plug, query: 'AI agent integrations' }
];

const formatCount = (value = 0) => new Intl.NumberFormat(undefined, { notation: value > 9999 ? 'compact' : 'standard' }).format(value);
const categoryFor = (repo, selected) => {
  const text = [repo.name, repo.description, ...(repo.topics || [])].join(' ').toLowerCase();
  if (selected !== 'all') return selected;
  if (/skill\.md|agent.skill|agent-skills/.test(text)) return 'skills';
  if (/mcp|model.context.protocol/.test(text)) return 'mcp';
  if (/plugin/.test(text)) return 'plugins';
  return 'integrations';
};

function InstallGuide({ repo, category, onClose }) {
  const skill = category === 'skills';
  const mcp = category === 'mcp';
  const steps = skill
    ? [
        'Open the repository and locate its SKILL.md file. Read the complete instructions and every referenced file before enabling it.',
        'Check the publisher, license, supported agent clients, dependencies, and any scripts or network access the skill requests.',
        'Download or clone only the skill folder into the skills directory supported by your chosen agent (for example, .agents/skills/<skill-name>/).',
        'Restart or refresh the agent, then confirm that the skill appears in its skills list. Do not run bundled scripts unless you have reviewed and explicitly approved them.',
        'Try the skill on a harmless test task. Disable or remove it if it requests unexpected permissions or behaves differently from its description.'
      ]
    : mcp
      ? [
          'Read the repository README and identify the supported transport: local stdio, Streamable HTTP, or another documented transport.',
          'Review package scripts, Dockerfiles, dependencies, network destinations, filesystem access, and required environment variables. Inspect the license and release history.',
          'Choose the install method documented by the project. Pin a reviewed release or commit instead of blindly installing the latest version.',
          'Add the server to K.E.Y only through the MCP setup flow. Enter secrets in the secure credential form; never paste them into a repository file or browser storage.',
          'Review requested tools and permissions, approve the connection, and run the connection test. Keep write-capable tools disabled until you need and trust them.'
        ]
      : [
          'Open the repository and read its README, release notes, license, and supported platform instructions.',
          'Check the publisher, maintenance activity, dependencies, required permissions, network access, and whether it is compatible with K.E.Y.',
          'Follow the repository’s own installation instructions. Do not assume every GitHub repository is a one-click extension.',
          'Review the permissions and configuration before connecting it to K.E.Y. Store credentials only in the secure credential flow.',
          'Run the documented verification step and test with a non-sensitive task before using it in a real workflow.'
        ];

  return (
    <div className="fixed inset-0 z-[90] bg-slate-950/45 backdrop-blur-sm flex items-center justify-center p-3" role="dialog" aria-modal="true" aria-label="Installation guide">
      <div className="w-full max-w-2xl max-h-[88vh] overflow-y-auto rounded-2xl bg-white border border-slate-200 shadow-2xl">
        <div className="sticky top-0 z-10 bg-white/95 backdrop-blur border-b border-slate-100 p-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-widest font-semibold text-blue-600">K.E.Y setup assistant</p>
            <h2 className="text-lg font-semibold text-slate-900 mt-1">Install guide · {repo.full_name}</h2>
            <p className="text-xs text-slate-500 mt-1">{category === 'skills' ? 'Agent skill' : category === 'mcp' ? 'MCP server' : category === 'plugins' ? 'Plugin' : 'Integration'} · Guided manual setup</p>
          </div>
          <button onClick={onClose} className="p-2 rounded-lg hover:bg-slate-100 text-slate-500" aria-label="Close guide"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-4 space-y-4">
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 flex gap-2 text-amber-900">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <p className="text-xs leading-relaxed">K.E.Y does not execute repository scripts automatically. Review code and permissions first. This guide is a safe checklist; the repository may require additional project-specific steps.</p>
          </div>
          <ol className="space-y-3">
            {steps.map((step, index) => (
              <li key={step} className="flex gap-3">
                <span className="w-7 h-7 shrink-0 rounded-full bg-blue-50 text-blue-700 text-xs font-semibold flex items-center justify-center">{index + 1}</span>
                <p className="text-sm leading-relaxed text-slate-700 pt-1">{step}</p>
              </li>
            ))}
          </ol>
          <div className="rounded-xl border border-slate-200 p-3 space-y-2">
            <div className="flex items-center gap-2 text-slate-800 text-xs font-semibold"><ShieldCheck className="w-4 h-4 text-emerald-600" /> Before enabling</div>
            <p className="text-xs text-slate-600">Confirm license compatibility, source integrity, requested permissions, secret handling, and rollback steps. K.E.Y should mark an extension as installable only after a compatibility and security check.</p>
          </div>
          <a href={repo.html_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-sm font-medium text-blue-700 hover:underline">Open source repository <ExternalLink className="w-3.5 h-3.5" /></a>
        </div>
      </div>
    </div>
  );
}

export default function ExtensionsMarketplace() {
  const [category, setCategory] = useState('all');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [repositories, setRepositories] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [guide, setGuide] = useState(null);
  const [sort, setSort] = useState('stars');

  const activeCategory = CATEGORIES.find((item) => item.id === category) || CATEGORIES[0];
  const searchQuery = useMemo(() => {
    const base = query.trim() || activeCategory.query;
    const qualifier = category === 'skills' ? ' (SKILL.md OR agent-skills OR skills)' : category === 'mcp' ? ' (MCP OR model-context-protocol)' : category === 'plugins' ? ' (plugin OR extension)' : category === 'integrations' ? ' (integration OR connector)' : '';
    return base + qualifier + ' fork:false';
  }, [query, activeCategory.query, category]);

  const loadRepositories = useCallback(async (signal) => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ q: searchQuery, sort, order: 'desc', per_page: '12', page: String(page) });
      const response = await fetch('https://api.github.com/search/repositories?' + params.toString(), {
        headers: { Accept: 'application/vnd.github+json' },
        signal
      });
      if (response.status === 403 || response.status === 429) throw new Error('GitHub search rate limit reached. Wait a little, then try again.');
      if (!response.ok) throw new Error('GitHub search is temporarily unavailable (HTTP ' + response.status + ').');
      const data = await response.json();
      setRepositories(Array.isArray(data.items) ? data.items : []);
    } catch (err) {
      if (err.name !== 'AbortError') {
        setRepositories([]);
        setError(err.message || 'Unable to search GitHub right now.');
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [searchQuery, sort, page]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => loadRepositories(controller.signal), 350);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [loadRepositories]);

  const changeCategory = (id) => { setCategory(id); setPage(1); setQuery(''); };
  const resetSearch = () => { setQuery(''); setPage(1); };

  return (
    <div className="h-full min-h-0 overflow-y-auto bg-slate-50">
      {guide && <InstallGuide repo={guide.repo} category={guide.category} onClose={() => setGuide(null)} />}
      <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-5">
        <header className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-2 text-[10px] uppercase tracking-widest font-semibold text-blue-700"><Puzzle className="w-3.5 h-3.5" /> Extensions ecosystem</div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-950 mt-1">Skills, Plugins & MCP</h1>
            <p className="text-sm text-slate-500 mt-1 max-w-2xl">Discover public GitHub projects that extend K.E.Y. Review compatibility, understand permissions, and follow a guided setup before connecting anything.</p>
          </div>
          <div className="text-[11px] text-slate-500 flex items-center gap-2"><ShieldCheck className="w-4 h-4 text-emerald-600" /> Safe-by-default discovery</div>
        </header>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {CATEGORIES.map((item) => {
            const Icon = item.icon;
            return <button key={item.id} onClick={() => changeCategory(item.id)} className={'rounded-xl border px-3 py-3 text-left transition ' + (category === item.id ? 'border-blue-200 bg-blue-50 text-blue-800 shadow-sm' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300')}>
              <Icon className="w-4 h-4 mb-2" />
              <span className="text-xs font-semibold">{item.label}</span>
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
                <div className="min-w-0">
                  <p className="text-[10px] text-slate-400 font-mono truncate">{repo.full_name}</p>
                  <h3 className="text-sm font-semibold text-slate-900 mt-1 break-words">{repo.name}</h3>
                </div>
                <span className="shrink-0 text-[10px] uppercase tracking-wide rounded-full bg-slate-100 text-slate-600 px-2 py-1">{kind}</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed line-clamp-3 min-h-10">{repo.description || 'No description provided by the repository owner.'}</p>
              <div className="flex flex-wrap items-center gap-3 text-[10px] text-slate-500">
                <span className="inline-flex items-center gap-1"><Star className="w-3 h-3" /> {formatCount(repo.stargazers_count)}</span>
                <span className="inline-flex items-center gap-1"><GitFork className="w-3 h-3" /> {formatCount(repo.forks_count)}</span>
                {repo.language && <span>{repo.language}</span>}
                <span>Updated {new Date(repo.updated_at).toLocaleDateString()}</span>
              </div>
              <div className="flex flex-wrap gap-1">{(repo.topics || []).slice(0, 4).map((topic) => <span key={topic} className="rounded-md bg-slate-50 border border-slate-100 px-1.5 py-1 text-[9px] text-slate-500">{topic}</span>)}</div>
              <div className="mt-auto pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                <a href={repo.html_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-blue-700">View repository <ExternalLink className="w-3 h-3" /></a>
                <button onClick={() => setGuide({ repo, category: kind })} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium"><Download className="w-3.5 h-3.5" /> Setup guide</button>
              </div>
            </article>;
          })}
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 pt-4">
          <p className="text-[10px] text-slate-400">Discovery is not an endorsement. Compatibility and installability must be verified per repository.</p>
          <div className="flex gap-2">
            <button disabled={page <= 1 || loading} onClick={() => setPage((value) => Math.max(1, value - 1))} className="p-2 rounded-lg border border-slate-200 bg-white disabled:opacity-40"><ChevronLeft className="w-4 h-4" /></button>
            <button disabled={repositories.length < 12 || loading} onClick={() => setPage((value) => value + 1)} className="p-2 rounded-lg border border-slate-200 bg-white disabled:opacity-40"><ChevronRight className="w-4 h-4" /></button>
          </div>
        </div>
      </div>
    </div>
  );
}
