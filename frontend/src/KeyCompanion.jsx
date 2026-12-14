import React, { useCallback, useEffect, useRef, useState } from 'react';
import botSvg from './key-companion.svg?raw';
import { getOfflineMaxReply } from './key-companion-fallback.js';
import { runWorkspaceIntelligenceScan, intelligenceReportToCsv, runTokenUsageReport, tokenUsageReportToCsv, runWorkspaceIndexScan, searchWorkspaceIndex, runWatchtowerReview, runWorkspaceAnalysis, workspaceAnalysisToCsv } from './key-companion-intelligence.js';
import './key-companion.css';

const PROFILE_KEY = 'key_companion_profile_v1';
const DEFAULT_NAME = 'MAX';
const PAGE_GUIDES = [
  { id: 'orchestrator', label: 'Orchestrator', terms: ['orchestrator', 'new build', 'start build', 'create a build'] },
  { id: 'my-builds', label: 'My Builds', terms: ['my builds', 'builds', 'saved builds'] },
  { id: 'tasks', label: 'Tasks & Topology', terms: ['tasks', 'topology', 'task history', 'workflows'] },
  { id: 'agents', label: 'Agents', terms: ['agents', 'agent', 'workforce'] },
  { id: 'providers', label: 'Providers & Models', terms: ['providers', 'provider', 'connect provider', 'integrations', 'models'] },
  { id: 'help', label: 'Help Center', terms: ['help', 'documentation', 'guide', 'support'] },
  { id: 'memory', label: 'Shared Memory', terms: ['memory', 'project context', 'context'] },
  { id: 'history', label: 'Chat History', terms: ['history', 'past runs', 'previous chats'] },
  { id: 'usage', label: 'Usage & Cost', terms: ['usage', 'token usage', 'tokens', 'cost', 'spend'] },
  { id: 'billing', label: 'Plans & Billing', terms: ['billing', 'plans', 'subscription'] },
  { id: 'observability', label: 'SRE & Telemetry', terms: ['observability', 'monitoring', 'system health'] },
  { id: 'projects', label: 'Projects', terms: ['projects', 'project'] },
  { id: 'legal', label: 'Legal & Privacy', terms: ['legal', 'privacy', 'terms'] },
  { id: 'settings', label: 'Settings', terms: ['settings', 'preferences', 'account settings'] }
];

function readProfile() {
  try {
    const value = JSON.parse(localStorage.getItem(PROFILE_KEY) || '{}');
    return {
      name: typeof value.name === 'string' && value.name.trim() ? value.name.trim().slice(0, 24) : DEFAULT_NAME,
      theme: ['ocean', 'nebula', 'solar'].includes(value.theme) ? value.theme : 'ocean',
      accessories: { shades: !!value.accessories?.shades, headphones: !!value.accessories?.headphones, crown: !!value.accessories?.crown },
      trust: Number.isFinite(value.trust) ? Math.max(0, Math.min(100, value.trust)) : 15,
      muted: !!value.muted
    };
  } catch {
    return { name: DEFAULT_NAME, theme: 'ocean', accessories: { shades: false, headphones: false, crown: false }, trust: 15, muted: false };
  }
}

function visible(element) {
  return !!element && element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden';
}

function labelOf(element) {
  return [element.innerText, element.getAttribute('aria-label'), element.getAttribute('title'), element.getAttribute('placeholder')]
    .filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

export default function KeyCompanion() {
  const [profile, setProfile] = useState(readProfile);
  const [chatOpen, setChatOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [giftOpen, setGiftOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [messages, setMessages] = useState([{ role: 'assistant', text: 'Hi! I am ' + readProfile().name + '. Ask me where something is and I will guide you around K.E.Y.' }]);
  const [bubble, setBubble] = useState({ text: 'Hi! I am ' + readProfile().name + '. Need a hand finding something?', action: null, actionLabel: '' });
  const [docked, setDocked] = useState(false);
  const [listening, setListening] = useState(false);
  const [scanState, setScanState] = useState({ status: 'idle', stage: '', report: null, error: '' });
  const [usageReportState, setUsageReportState] = useState({ status: 'idle', period: 'week', stage: '', report: null, error: '' });
  const [indexState, setIndexState] = useState({ status: 'idle', stage: '', report: null, error: '' });
  const [watchtowerState, setWatchtowerState] = useState({ status: 'idle', stage: '', report: null, error: '' });
  const [analysisState, setAnalysisState] = useState({ status: 'idle', stage: '', report: null, error: '' });
  const [maxSubscription, setMaxSubscription] = useState({ loading: true, subscription: { planCode: 'free', hasProAccess: false }, product: { priceMinor: null, currency: null, interval: 'month' }, billingAvailable: false, error: '' });
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [checkoutMessage, setCheckoutMessage] = useState('');
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [monitoringState, setMonitoringState] = useState({ loading: false, saving: false, enabled: false, workspaceId: '', intervalSeconds: 21600, lastScannedAt: null, nextRunAt: null, lastErrorCode: null, report: null, reportHash: null, notificationsEnabled: true, reportAcknowledged: false, acknowledgedAt: null, hasUnacknowledgedReport: false, showInAppAlert: false, error: '' });
  const [workspaceContextEnabled, setWorkspaceContextEnabled] = useState(() => { try { return localStorage.getItem('key_max_workspace_context') === 'enabled'; } catch { return false; } });
  const [assistantState, setAssistantState] = useState({ status: 'idle' });
  const [managedServiceState, setManagedServiceState] = useState('checking');
  const [indexQuery, setIndexQuery] = useState('');
  const [position, setPosition] = useState(() => ({ x: Math.max(8, window.innerWidth - 112), y: Math.max(90, window.innerHeight - 148) }));
  const botRef = useRef(null);
  const bubbleTimer = useRef(null);
  const dragRef = useRef({ active: false, moved: false, dx: 0, dy: 0 });
  const guideRegistry = useRef({});
  const recognitionRef = useRef(null);

  useEffect(() => {
    let active = true;
    fetch('/api/v1/max/chat/status', { credentials: 'include' })
      .then(async (response) => {
        if (!response.ok) throw new Error('MAX service status unavailable');
        return response.json();
      })
      .then((body) => {
        if (active) setManagedServiceState(body.configured === true ? 'ready' : 'not-configured');
      })
      .catch(() => {
        if (active) setManagedServiceState('unknown');
      });
    return () => { active = false; };
  }, []);

  const saveProfile = useCallback((next) => {
    setProfile(next);
    try { localStorage.setItem(PROFILE_KEY, JSON.stringify(next)); } catch { /* storage may be unavailable */ }
  }, []);

  const speak = useCallback((text) => {
    if (profile.muted || !('speechSynthesis' in window) || !text) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(String(text).slice(0, 500));
    utterance.lang = 'en-US';
    utterance.rate = 0.96;
    utterance.pitch = 1.12;
    window.speechSynthesis.speak(utterance);
    setExpression('voice');
  }, [profile.muted]);

  const setExpression = useCallback((mode) => {
    const svg = botRef.current?.querySelector('#bot-body-rig');
    if (!svg) return;
    const classes = ['arms-idle', 'arms-guide-left', 'arms-guide-right', 'arms-celebrate', 'arms-thinking', 'arms-caution', 'arms-love'];
    svg.classList.remove(...classes);
    const className = ({ guiding: 'arms-guide-left', guide: 'arms-guide-left', celebrate: 'arms-celebrate', happy: 'arms-celebrate', thinking: 'arms-thinking', caution: 'arms-caution', love: 'arms-love', voice: 'arms-idle' })[mode] || 'arms-idle';
    svg.classList.add(className);
    const normal = svg.querySelector('#eyes-normal');
    const happy = svg.querySelector('#eyes-happy');
    const love = svg.querySelector('#eyes-love');
    const wave = svg.querySelector('#visor-voice-wave');
    if (normal) normal.setAttribute('opacity', mode === 'love' || mode === 'celebrate' || mode === 'happy' ? '0' : '1');
    if (happy) happy.setAttribute('opacity', mode === 'celebrate' || mode === 'happy' ? '1' : '0');
    if (love) love.setAttribute('opacity', mode === 'love' ? '1' : '0');
    if (wave) wave.setAttribute('opacity', mode === 'voice' ? '1' : '0');
  }, []);

  const showBubble = useCallback((text, action = null, actionLabel = '') => {
    setBubble({ text, action, actionLabel });
    window.clearTimeout(bubbleTimer.current);
    if (!action) bubbleTimer.current = window.setTimeout(() => setBubble((current) => ({ ...current, text: '' })), 9000);
  }, []);

  const moveToElement = useCallback((element, message, action = null, actionLabel = '') => {
    if (!element || !visible(element)) return false;
    document.querySelectorAll('.key-companion-target').forEach((node) => node.classList.remove('key-companion-target'));
    element.classList.add('key-companion-target');
    const rect = element.getBoundingClientRect();
    const width = 88;
    const x = rect.right + width + 22 < window.innerWidth ? rect.right + 12 : Math.max(8, rect.left - width - 12);
    const y = Math.max(8, Math.min(window.innerHeight - 112, rect.top + rect.height / 2 - 50));
    setPosition({ x, y });
    setExpression('guiding');
    showBubble(message, action, actionLabel);
    window.setTimeout(() => element.classList.remove('key-companion-target'), 7000);
    return true;
  }, [setExpression, showBubble]);

  const findVisibleNav = useCallback((page) => {
    const candidates = [...document.querySelectorAll('aside nav button, nav[aria-label] button, nav button')].filter(visible);
    return candidates.find((element) => {
      const label = labelOf(element).toLowerCase();
      return label.includes(page.label.toLowerCase()) || label.includes(page.id.replace('-', ' '));
    }) || null;
  }, []);

  const findControl = useCallback((query) => {
    const q = query.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').trim();
    const controls = [...document.querySelectorAll('button, a[href], [role="button"], input, select, textarea')].filter((element) =>
      visible(element) && !element.closest('.key-companion-root')
    );
    const exact = controls.find((element) => labelOf(element).toLowerCase() === q);
    if (exact) return exact;
    return controls.find((element) => {
      const label = labelOf(element).toLowerCase();
      return q.length > 2 && (label.includes(q) || q.split(/\s+/).filter((word) => word.length > 3).some((word) => label.includes(word)));
    }) || null;
  }, []);

  const findAndGuide = useCallback((query) => {
    const raw = String(query || '').trim();
    if (!raw) return false;
    const lower = raw.toLowerCase();
    const registered = Object.entries(guideRegistry.current).find(([keyword]) => lower.includes(keyword));
    if (registered) {
      const element = document.querySelector(registered[1].selector);
      return moveToElement(element, registered[1].message || ('Here is ' + registered[0] + '.'));
    }
    const page = PAGE_GUIDES.find((item) => item.terms.some((term) => lower.includes(term)));
    if (page) {
      const nav = findVisibleNav(page);
      if (!nav) {
        showBubble('I could not find the ' + page.label + ' navigation control in the current layout. Open the sidebar and ask me again.');
        return false;
      }
      const current = nav.getAttribute('aria-current') === 'page';
      const guideCurrentPage = () => {
        const terms = page.id === 'providers' ? ['connect provider', 'add provider', 'browse providers', 'connect'] :
          page.id === 'agents' ? ['create agent', 'new agent', 'add agent'] :
          page.id === 'orchestrator' ? ['describe what you want', 'build something', 'start building', 'send'] :
          page.id === 'usage' ? ['usage', 'export', 'search usage'] : [];
        const next = terms.map(findControl).find(Boolean);
        if (next) moveToElement(next, 'You are on ' + page.label + '. ' + (labelOf(next) || 'This control') + ' is the next place to look.');
        else showBubble('You are on ' + page.label + '. I can point out controls here when they are visible.');
      };
      moveToElement(nav, current ? 'You are already on ' + page.label + '.' : 'Let us open ' + page.label + '. I will show you where to go.', () => {
        if (!current) nav.click();
        window.setTimeout(guideCurrentPage, 500);
      }, current ? 'Show me this page' : 'Open ' + page.label);
      return true;
    }
    const target = findControl(raw);
    if (target) return moveToElement(target, 'I found “' + labelOf(target).slice(0, 72) + '”. Here it is!');
    showBubble('I am still learning that part of K.E.Y. Try Providers, Agents, Workflows, My Builds, Usage & Cost, Projects or Settings.');
    setExpression('thinking');
    return false;
  }, [findVisibleNav, findControl, moveToElement, showBubble, setExpression]);

  const openChat = useCallback(() => { setDocked(false); setChatOpen(true); setBubble((b) => ({ ...b, text: '' })); }, []);
  const closeChat = useCallback(() => setChatOpen(false), []);
  const isMaxPro = maxSubscription.subscription?.hasProAccess === true;
  const toggleWorkspaceContext = useCallback(() => {
    const next = !workspaceContextEnabled;
    setWorkspaceContextEnabled(next);
    try { localStorage.setItem('key_max_workspace_context', next ? 'enabled' : 'disabled'); } catch { /* preference remains in component state */ }
    showBubble(next
      ? 'Workspace context is enabled for MAX Pro conversations. Only the selected workspace metadata index is shared with managed MAX inference.'
      : 'Workspace context is disabled. MAX conversations will not include workspace metadata.');
  }, [showBubble, workspaceContextEnabled]);

  const maxPriceLabel = Number.isSafeInteger(maxSubscription.product?.priceMinor) && maxSubscription.product.priceMinor > 0 && /^[A-Z]{3}$/.test(maxSubscription.product?.currency || '')
    ? new Intl.NumberFormat(undefined, { style: 'currency', currency: maxSubscription.product.currency }).format(maxSubscription.product.priceMinor / 100)
    : null;

  const openMaxUpgrade = useCallback((feature) => {
    setChatOpen(true);
    setSettingsOpen(false);
    setUpgradeOpen(true);
    const message = (feature || 'This feature') + ' is part of MAX Pro. MAX Free remains available, and MAX Pro is an optional add-on independent of your K.E.Y. plan.';
    setMessages((items) => [...items, { role: 'assistant', text: message }]);
    showBubble(message);
  }, [showBubble]);

  const requestMaxCheckout = useCallback(async () => {
    setCheckoutMessage('');
    setCheckoutLoading(true);
    try {
      const response = await fetch('/api/v1/max/subscription/checkout', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body?.error?.message || 'MAX Pro checkout is not available yet.');
      if (typeof body.checkoutUrl !== 'string' || !/^https:\/\//i.test(body.checkoutUrl)) throw new Error('The checkout provider did not return a secure URL.');
      window.location.assign(body.checkoutUrl);
    } catch (error) {
      const message = error.message || 'MAX Pro checkout could not be started.';
      setCheckoutMessage(message);
      showBubble(message);
    } finally {
      setCheckoutLoading(false);
    }
  }, [showBubble]);

  const toggleMaxMonitoring = useCallback(async () => {
    if (!isMaxPro) { openMaxUpgrade('Automatic workspace monitoring'); return; }
    if (!monitoringState.workspaceId) { setMonitoringState((current) => ({ ...current, error: 'No active workspace is available for monitoring.' })); return; }
    const enabled = !monitoringState.enabled;
    setMonitoringState((current) => ({ ...current, saving: true, error: '' }));
    try {
      const response = await fetch('/api/v1/max/monitoring', { method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workspaceId: monitoringState.workspaceId, enabled }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body?.error?.message || 'Monitoring preference could not be saved.');
      setMonitoringState((current) => ({ ...current, ...body.monitoring, saving: false, error: '' }));
      showBubble(enabled ? 'Automatic workspace monitoring is enabled. MAX will check for new evidence on its scheduled cycle.' : 'Automatic workspace monitoring is paused.');
    } catch (error) {
      setMonitoringState((current) => ({ ...current, saving: false, error: error.message || 'Monitoring preference could not be saved.' }));
    }
  }, [isMaxPro, monitoringState.enabled, monitoringState.workspaceId, openMaxUpgrade, showBubble]);

  const toggleMaxNotifications = useCallback(async () => {
    if (!isMaxPro || !monitoringState.workspaceId) return;
    const notificationsEnabled = !monitoringState.notificationsEnabled;
    setMonitoringState((current) => ({ ...current, saving: true, error: '' }));
    try {
      const response = await fetch('/api/v1/max/monitoring/preferences', {
        method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId: monitoringState.workspaceId, notificationsEnabled })
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body?.error?.message || 'Alert preference could not be saved.');
      setMonitoringState((current) => ({ ...current, ...body.monitoring, workspaceId: current.workspaceId, saving: false, error: '' }));
      showBubble(notificationsEnabled ? 'MAX in-app alerts are enabled.' : 'MAX in-app alerts are muted. Monitoring will continue in the background.');
    } catch (error) {
      setMonitoringState((current) => ({ ...current, saving: false, error: error.message || 'Alert preference could not be saved.' }));
    }
  }, [isMaxPro, monitoringState.notificationsEnabled, monitoringState.workspaceId, showBubble]);

  const acknowledgeMaxReport = useCallback(async () => {
    if (!isMaxPro || !monitoringState.workspaceId || !monitoringState.hasUnacknowledgedReport) return;
    setMonitoringState((current) => ({ ...current, saving: true, error: '' }));
    try {
      const response = await fetch('/api/v1/max/monitoring/acknowledge', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId: monitoringState.workspaceId, reportHash: monitoringState.reportHash })
      });
      const body = await response.json().catch(() => ({}));
      if (response.status === 409 && body?.error?.code === 'REPORT_CHANGED') {
        const latestResponse = await fetch('/api/v1/max/monitoring?workspaceId=' + encodeURIComponent(monitoringState.workspaceId), { credentials: 'include', cache: 'no-store' });
        const latestBody = await latestResponse.json().catch(() => ({}));
        if (!latestResponse.ok) throw new Error(latestBody?.error?.message || 'The latest monitoring report could not be loaded.');
        setMonitoringState((current) => ({ ...current, ...latestBody.monitoring, workspaceId: current.workspaceId, saving: false, error: '' }));
        showBubble('A newer monitoring report arrived. I have loaded it; review the latest report before acknowledging it.');
        return;
      }
      if (!response.ok) throw new Error(body?.error?.message || 'The report could not be acknowledged.');
      setMonitoringState((current) => ({ ...current, ...body.monitoring, workspaceId: current.workspaceId, saving: false, error: '' }));
      showBubble('Monitoring report marked as reviewed. A newer report will appear as new.');
    } catch (error) {
      setMonitoringState((current) => ({ ...current, saving: false, error: error.message || 'The report could not be acknowledged.' }));
    }
  }, [isMaxPro, monitoringState.hasUnacknowledgedReport, monitoringState.reportHash, monitoringState.workspaceId, showBubble]);

  const startWorkspaceAnalysis = useCallback(async () => {
    if (!isMaxPro) { openMaxUpgrade('Workspace analysis'); return; }
    if (analysisState.status === 'running') return;
    setAnalysisState({ status: 'running', stage: 'Starting', report: null, error: '' });
    const opening = 'I am refreshing your workspace index and reviewing project activity, workflow health, task retries, builds and usage evidence. This is read-only.';
    showBubble(opening);
    speak(opening);
    try {
      const report = await runWorkspaceAnalysis({ onStage: (stage) => setAnalysisState((current) => ({ ...current, stage })) });
      setAnalysisState({ status: 'complete', stage: 'Complete', report, error: '' });
      const summary = 'Workspace analysis complete. ' + report.summary.projects + ' projects, ' + report.summary.failedWorkflows + ' failed workflows, ' + report.summary.staleTasks + ' stale tasks and ' + report.summary.failedBuilds + ' failed builds were found in the available sample. I have prepared ' + report.findings.length + ' evidence-based findings.';
      showBubble(summary);
      speak(summary);
      setMessages((items) => [...items, { role: 'assistant', text: summary }]);
      setExpression(report.findings.some((item) => item.severity === 'warning') ? 'caution' : 'celebrate');
    } catch (error) {
      setAnalysisState({ status: 'error', stage: '', report: null, error: error.message || 'Workspace analysis could not be completed.' });
      showBubble(error.message || 'Workspace analysis could not be completed.');
      speak(error.message || 'Workspace analysis could not be completed.');
      setExpression('caution');
    }
  }, [analysisState.status, isMaxPro, openMaxUpgrade, showBubble, speak, setExpression]);

  const exportWorkspaceAnalysis = useCallback(() => {
    if (!analysisState.report) return;
    const blob = new Blob([workspaceAnalysisToCsv(analysisState.report)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'key-max-workspace-analysis-' + new Date(analysisState.report.generatedAt).toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }, [analysisState.report]);

  const startWatchtower = useCallback(async () => {
    if (!isMaxPro) { openMaxUpgrade('Watchtower monitoring'); return; }
    if (watchtowerState.status === 'running') return;
    setWatchtowerState({ status: 'running', stage: 'Starting', report: null, error: '' });
    const opening = 'I am checking recent provider response signals, workflow failures and agent activity. Provider quota will remain unknown unless an integration reports it directly.';
    showBubble(opening);
    speak(opening);
    try {
      const report = await runWatchtowerReview({ onStage: (stage) => setWatchtowerState((current) => ({ ...current, stage })) });
      setWatchtowerState({ status: 'complete', stage: 'Complete', report, error: '' });
      const warnings = report.findings.filter((item) => item.severity === 'warning').length;
      const summary = 'Watchtower review complete. ' + warnings + ' warning(s), ' + report.failedWorkflows.length + ' failed workflow(s), and ' + report.providers.reduce((sum, item) => sum + item.observedRateLimits, 0) + ' observed rate-limit signal(s). Provider quota visibility is unavailable where providers do not report it.';
      setMessages((items) => [...items, { role: 'assistant', text: summary }]);
      showBubble(summary);
      speak(summary);
      setExpression(warnings ? 'caution' : 'celebrate');
    } catch (error) {
      setWatchtowerState({ status: 'error', stage: '', report: null, error: error.message || 'Watchtower could not complete the review.' });
      showBubble(error.message || 'Watchtower could not complete the review.');
      setExpression('caution');
    }
  }, [watchtowerState.status, isMaxPro, openMaxUpgrade, showBubble, speak, setExpression]);

  const startWorkspaceScan = useCallback(async () => {
    if (scanState.status === 'scanning') return;
    setScanState({ status: 'scanning', stage: 'Overview', report: null, error: '' });
    showBubble('I am reviewing your workspace using secure, read-only data sources.');
    try {
      const report = await runWorkspaceIntelligenceScan({
        onStage: (stage) => setScanState((current) => ({ ...current, stage }))
      });
      setScanState({ status: 'complete', stage: 'Complete', report, error: '' });
      setExpression('celebrate');
      showBubble('Your workspace report is ready. It contains verified workspace metadata and usage totals.');
      setMessages((items) => [...items, { role: 'assistant', text: 'Workspace scan complete. I found ' + report.summary.providers + ' provider connections, ' + report.summary.agents + ' agents, ' + report.summary.workflows + ' workflows and ' + report.summary.builds + ' builds. Review or export the report below.' }]);
    } catch (error) {
      setScanState({ status: 'error', stage: '', report: null, error: error.message || 'Workspace scan could not be completed.' });
      showBubble(error.message || 'I could not complete the workspace scan. Please try again.');
      setExpression('caution');
    }
  }, [scanState.status, showBubble, setExpression]);

  const startWorkspaceIndex = useCallback(async () => {
    if (!isMaxPro) { openMaxUpgrade('Workspace indexing'); return; }
    if (indexState.status === 'scanning') return;
    setIndexState({ status: 'scanning', stage: 'Starting', report: null, error: '' });
    const opening = 'I will securely index workspace metadata, compare it with the previous snapshot, and show what changed.';
    showBubble(opening);
    speak(opening);
    try {
      const report = await runWorkspaceIndexScan({
        onStage: (stage) => setIndexState((current) => ({ ...current, stage }))
      });
      setIndexState({ status: 'complete', stage: 'Complete', report, error: '' });
      const changes = report.changeTotals;
      const summary = 'Workspace index updated. ' + report.indexedItems.toLocaleString() + ' metadata records indexed. ' +
        changes.added + ' added, ' + changes.updated + ' updated and ' + changes.removed + ' no longer in the current index window since the previous scan.';
      setMessages((items) => [...items, { role: 'assistant', text: summary }]);
      showBubble('Your workspace index is ready. I found ' + changes.added + ' new, ' + changes.updated + ' updated and ' + changes.removed + ' removed records.');
      setExpression('celebrate');
    } catch (error) {
      setIndexState({ status: 'error', stage: '', report: null, error: error.message || 'Workspace indexing could not be completed.' });
      showBubble(error.message || 'I could not update the workspace index. Please try again.');
      setExpression('caution');
    }
  }, [indexState.status, isMaxPro, openMaxUpgrade, showBubble, speak, setExpression]);

  const startTokenReport = useCallback(async (period = 'week') => {
    if (!isMaxPro) { openMaxUpgrade('Token usage reports'); return; }
    if (usageReportState.status === 'running') return;
    setUsageReportState({ status: 'running', period, stage: 'Starting', report: null, error: '' });
    const periodLabel = period === 'day' ? 'today' : period === 'month' ? 'this month' : 'this week';
    const opening = 'Okay sir. I will review your token usage for ' + periodLabel + ', compare providers and models, and prepare an evidence-based report.';
    showBubble(opening);
    speak(opening);
    try {
      const report = await runTokenUsageReport({
        period,
        onStage: (stage) => setUsageReportState((current) => ({ ...current, stage }))
      });
      setUsageReportState({ status: 'complete', period, stage: 'Complete', report, error: '' });
      const summary = 'Sir, your report is ready. I found ' + report.totals.totalTokens.toLocaleString() + ' tokens across ' + report.totals.events + ' usage events. There were ' + report.totals.retriedEvents + ' retry attempts and ' + report.totals.failedEvents + ' failed calls. I have included the evidence and recommendations.';
      showBubble(summary);
      speak(summary);
      setMessages((items) => [...items, { role: 'assistant', text: summary }]);
    } catch (error) {
      setUsageReportState({ status: 'error', period, stage: '', report: null, error: error.message || 'Token usage report could not be completed.' });
      const message = 'I could not complete the token usage report: ' + (error.message || 'usage data is unavailable.');
      showBubble(message);
      speak(message);
    }
  }, [usageReportState.status, isMaxPro, openMaxUpgrade, showBubble, speak]);

  const exportTokenReport = useCallback(() => {
    if (!usageReportState.report) return;
    const blob = new Blob([tokenUsageReportToCsv(usageReportState.report)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'key-token-usage-' + usageReportState.period + '-' + new Date(usageReportState.report.generatedAt).toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }, [usageReportState.report, usageReportState.period]);

  const copyWorkspaceReport = useCallback(async () => {
    if (!scanState.report) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(scanState.report, null, 2));
      showBubble('Workspace report copied as JSON.');
    } catch {
      showBubble('Clipboard access is unavailable. You can export the CSV report instead.');
    }
  }, [scanState.report, showBubble]);

  const exportWorkspaceReport = useCallback(() => {
    if (!scanState.report) return;
    const blob = new Blob([intelligenceReportToCsv(scanState.report)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'key-workspace-intelligence-' + new Date(scanState.report.generatedAt).toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }, [scanState.report]);

  const requestMaxAssistantReply = useCallback(async (query) => {
    setAssistantState({ status: 'running' });
    try {
      const history = messages.slice(-10).map((message) => ({ role: message.role, content: String(message.text || '').slice(-4000) }));
      while (history.length && history.reduce((total, message) => total + message.content.length, query.length) > 12000) history.shift();
      history.push({ role: 'user', content: query });
      const response = await fetch('/api/v1/max/chat', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: history, includeWorkspaceContext: isMaxPro && workspaceContextEnabled, workspaceId: localStorage.getItem('key_workspace_id') || undefined }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        const error = new Error(body?.error?.message || 'MAX could not complete this response.');
        error.code = body?.error?.code;
        throw error;
      }
      const reply = typeof body.reply === 'string' ? body.reply.trim() : '';
      if (!reply) throw new Error('MAX returned an empty response.');
      setMessages((items) => [...items, { role: 'assistant', text: reply }]);
      speak(reply);
    } catch (error) {
      const offlineReply = error.code === 'MAX_INFERENCE_NOT_CONFIGURED' ? getOfflineMaxReply(query) : null;
      const message = offlineReply || (error.code === 'MAX_INFERENCE_NOT_CONFIGURED'
        ? 'My independent reasoning service is not connected yet. I can still guide you around K.E.Y. and run the available workspace reports.'
        : error.message || 'I could not complete that response. Please try again.');
      setMessages((items) => [...items, { role: 'assistant', text: message }]);
      showBubble(message);
    } finally {
      setAssistantState({ status: 'idle' });
    }
  }, [messages, showBubble, speak, isMaxPro, workspaceContextEnabled]);

  const sendMessage = useCallback((text) => {
    const query = String(text || '').trim();
    if (!query || assistantState.status === 'running') return;
    if (query.length > 4000) {
      showBubble('Messages to MAX are limited to 4,000 characters. Please split this into a couple of shorter messages.');
      return;
    }
    setMessages((items) => [...items, { role: 'user', text: query }]);
    setDraft('');
    const lower = query.toLowerCase();
    if (/(analy[sz]e workspace|workspace analysis|project report|workspace report|bottleneck|recurring failure|workspace summary)/.test(lower)) {
      void startWorkspaceAnalysis();
      return;
    }
    if (/(watchtower|monitor workspace|provider quota|rate limit alerts)/.test(lower)) {
      void startWatchtower();
      return;
    }
    if (/(token|usage|consumption).*(report|analyse|analyze|analysis|this week|today|this month)|(report|analyse|analyze|analysis).*(token|usage|consumption)/.test(lower)) {
      const period = /today|this day|daily/.test(lower) ? 'day' : /this month|monthly|month/.test(lower) ? 'month' : 'week';
      void startTokenReport(period);
      return;
    }
    const navigationIntent = /^(open|show|go to|take me to|find|where is|navigate to)\b/.test(lower) || /\b(connect providers|show agents|open settings)\b/.test(lower);
    if (navigationIntent) {
      const guided = findAndGuide(query);
      if (guided) {
        const reply = 'On it! I will guide you to the right place.';
        setMessages((items) => [...items, { role: 'assistant', text: reply }]);
        speak(reply);
        return;
      }
    }
    void requestMaxAssistantReply(query);
  }, [assistantState.status, findAndGuide, requestMaxAssistantReply, showBubble, speak, startTokenReport, startWatchtower, startWorkspaceAnalysis]);

  const setName = useCallback((value) => {
    const name = String(value || '').trim().slice(0, 24) || DEFAULT_NAME;
    saveProfile({ ...profile, name });
    setMessages((items) => [...items, { role: 'assistant', text: 'Nice! You can call me ' + name + ' from now on.' }]);
    showBubble('You can call me ' + name + ' now!');
  }, [profile, saveProfile, showBubble]);

  const setTheme = useCallback((theme) => {
    const palettes = {
      ocean: ['#7dd3fc', '#2563eb', '#1e3a8a', '#7dd3fc', '#0284c7'],
      nebula: ['#d8b4fe', '#9333ea', '#581c87', '#e9d5ff', '#9333ea'],
      solar: ['#fde68a', '#f59e0b', '#92400e', '#fef3c7', '#d97706']
    };
    const colors = palettes[theme] || palettes.ocean;
    const svg = botRef.current?.querySelector('#bot-body-rig');
    ['core-stop-0', 'core-stop-1', 'core-stop-2', 'arm-stop-0', 'arm-stop-1'].forEach((id, index) => {
      svg?.querySelector('#' + id)?.setAttribute('stop-color', colors[index]);
    });
    saveProfile({ ...profile, theme });
  }, [profile, saveProfile]);

  const giveGift = useCallback((gift) => {
    const trust = Math.min(100, profile.trust + gift.points);
    saveProfile({ ...profile, trust, accessories: gift.crown ? { ...profile.accessories, crown: true } : profile.accessories });
    const svg = botRef.current?.querySelector('#bot-body-rig');
    if (gift.crown) svg?.querySelector('#royal-crown-prop')?.setAttribute('opacity', '1');
    setExpression('love');
    showBubble('Thank you for the ' + gift.label + '! That was thoughtful. 💙');
    speak('Thank you for the ' + gift.label + '!');
  }, [profile, saveProfile, setExpression, showBubble, speak]);

  useEffect(() => {
    let active = true;
    fetch('/api/v1/max/subscription', { credentials: 'include', cache: 'no-store', headers: { Accept: 'application/json' } })
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body?.error?.message || 'MAX subscription status is unavailable.');
        if (active) setMaxSubscription({ ...body, loading: false, error: '' });
      })
      .catch((error) => {
        if (active) setMaxSubscription((current) => ({ ...current, loading: false, error: error.message || 'MAX subscription status is unavailable.' }));
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!isMaxPro) {
      setMonitoringState({ loading: false, saving: false, enabled: false, workspaceId: '', intervalSeconds: 21600, lastScannedAt: null, nextRunAt: null, lastErrorCode: null, report: null, reportHash: null, notificationsEnabled: true, reportAcknowledged: false, acknowledgedAt: null, hasUnacknowledgedReport: false, error: '' });
      return undefined;
    }
    let active = true;
    setMonitoringState((current) => ({ ...current, loading: true, error: '' }));
    const loadMonitoring = async () => {
      const identityResponse = await fetch('/api/v1/auth/me', { credentials: 'include', cache: 'no-store' });
      const identity = await identityResponse.json().catch(() => ({}));
      if (!identityResponse.ok) throw new Error('Sign in to load MAX monitoring settings.');
      const preferredWorkspaceId = localStorage.getItem('key_workspace_id');
      const workspaceId = identity.workspaces?.find((workspace) => workspace.id === preferredWorkspaceId)?.id || identity.workspaces?.[0]?.id;
      if (!workspaceId) throw new Error('No active workspace is available for monitoring.');
      const response = await fetch('/api/v1/max/monitoring?workspaceId=' + encodeURIComponent(workspaceId), { credentials: 'include', cache: 'no-store' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body?.error?.message || 'MAX monitoring status is unavailable.');
      if (active) setMonitoringState({ ...body.monitoring, loading: false, saving: false, workspaceId, error: '' });
    };
    loadMonitoring().catch((error) => {
      if (active) setMonitoringState((current) => ({ ...current, loading: false, error: error.message || 'MAX monitoring status is unavailable.' }));
    });
    return () => { active = false; };
  }, [isMaxPro]);

  useEffect(() => {
    if (!isMaxPro) return undefined;
    let active = true;
    const refresh = async () => {
      try {
        const identityResponse = await fetch('/api/v1/auth/me', { credentials: 'include', cache: 'no-store' });
        const identity = await identityResponse.json().catch(() => ({}));
        if (!identityResponse.ok) throw new Error('Sign in to load MAX monitoring settings.');
        const preferredWorkspaceId = localStorage.getItem('key_workspace_id');
        const workspaceId = identity.workspaces?.find((workspace) => workspace.id === preferredWorkspaceId)?.id || identity.workspaces?.[0]?.id;
        if (!workspaceId) throw new Error('No active workspace is available for monitoring.');
        if (active) setMonitoringState((current) => current.workspaceId === workspaceId ? current : {
          loading: true, saving: false, enabled: false, workspaceId, intervalSeconds: 21600,
          lastScannedAt: null, nextRunAt: null, lastErrorCode: null, report: null, reportHash: null,
          notificationsEnabled: true, reportAcknowledged: false, acknowledgedAt: null,
          hasUnacknowledgedReport: false, showInAppAlert: false, error: ''
        });
        const response = await fetch('/api/v1/max/monitoring?workspaceId=' + encodeURIComponent(workspaceId), { credentials: 'include', cache: 'no-store' });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body?.error?.message || 'MAX monitoring status is unavailable.');
        if (active) setMonitoringState((current) => ({ ...current, ...body.monitoring, workspaceId, loading: false, saving: false, error: '' }));
      } catch (error) {
        if (active) setMonitoringState((current) => ({ ...current, error: error.message || 'MAX monitoring status is unavailable.' }));
      }
    };
    const timer = window.setInterval(refresh, 60000);
    return () => { active = false; window.clearInterval(timer); };
  }, [isMaxPro]);

  useEffect(() => {
    setTheme(profile.theme);
    const svg = botRef.current?.querySelector('#bot-body-rig');
    if (svg) {
      svg.querySelector('#cyber-shades-prop')?.setAttribute('opacity', profile.accessories.shades ? '1' : '0');
      svg.querySelector('#dj-headphones-prop')?.setAttribute('opacity', profile.accessories.headphones ? '1' : '0');
      svg.querySelector('#royal-crown-prop')?.setAttribute('opacity', profile.accessories.crown ? '1' : '0');
    }
    setBubble((current) => current.text ? { ...current, text: 'Hi! I am ' + profile.name + '. Need a hand finding something?' } : current);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    window.KeyBot = {
      registerGuide(keyword, options = {}) { if (keyword && options.selector) guideRegistry.current[String(keyword).toLowerCase()] = options; },
      guideTo(selectorOrElement, message = 'Look right here!') {
        const element = typeof selectorOrElement === 'string' ? document.querySelector(selectorOrElement) : selectorOrElement;
        return moveToElement(element, message);
      },
      findAndGuide,
      speak,
      setExpression,
      openChat,
      closeChat,
      setName
    };
    window.dispatchEvent(new CustomEvent('keybot:ready'));
    return () => {
      delete window.KeyBot;
      document.querySelectorAll('.key-companion-target').forEach((node) => node.classList.remove('key-companion-target'));
      window.clearTimeout(bubbleTimer.current);
      window.speechSynthesis?.cancel();
    };
  }, [findAndGuide, moveToElement, speak, setExpression, openChat, closeChat, setName]);

  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') { closeChat(); setSettingsOpen(false); setGiftOpen(false); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [closeChat]);

  useEffect(() => {
    const onPointerMove = (event) => {
      if (event.pointerType !== 'mouse' || dragRef.current.active || docked || chatOpen || settingsOpen) return;
      if (event.target?.closest?.('input, textarea, select, button, a, .key-companion-root')) return;
      setPosition((current) => {
        const x = Math.max(8, Math.min(window.innerWidth - 96, event.clientX + 24));
        const y = Math.max(8, Math.min(window.innerHeight - 112, event.clientY - 54));
        return Math.abs(current.x - x) + Math.abs(current.y - y) < 18 ? current : { x, y };
      });
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    return () => window.removeEventListener('pointermove', onPointerMove);
  }, [docked, chatOpen, settingsOpen]);

  useEffect(() => () => recognitionRef.current?.stop(), []);

  const startListening = () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) { showBubble('Voice input is not available in this browser. You can still type to me.'); return; }
    const recognition = new SpeechRecognition();
    recognition.lang = 'en-US';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognitionRef.current = recognition;
    recognition.onstart = () => setListening(true);
    recognition.onend = () => setListening(false);
    recognition.onerror = () => { setListening(false); showBubble('I could not hear that clearly. Please try typing instead.'); };
    recognition.onresult = (event) => sendMessage(event.results?.[0]?.[0]?.transcript || '');
    recognition.start();
  };

  const toggleAccessory = (key) => {
    const accessories = { ...profile.accessories, [key]: !profile.accessories[key] };
    saveProfile({ ...profile, accessories });
    const svg = botRef.current?.querySelector('#bot-body-rig');
    const id = key === 'shades' ? '#cyber-shades-prop' : key === 'headphones' ? '#dj-headphones-prop' : '#royal-crown-prop';
    svg?.querySelector(id)?.setAttribute('opacity', accessories[key] ? '1' : '0');
  };

  const handleDragStart = (event) => {
    if (event.button !== undefined && event.button !== 0) return;
    dragRef.current = { active: true, moved: false, dx: event.clientX - position.x, dy: event.clientY - position.y };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const handleDragMove = (event) => {
    if (!dragRef.current.active) return;
    const x = Math.max(4, Math.min(window.innerWidth - 92, event.clientX - dragRef.current.dx));
    const y = Math.max(4, Math.min(window.innerHeight - 108, event.clientY - dragRef.current.dy));
    if (Math.abs(x - position.x) + Math.abs(y - position.y) > 4) dragRef.current.moved = true;
    setPosition({ x, y });
  };
  const handleDragEnd = () => { const moved = dragRef.current.moved; dragRef.current.active = false; if (!moved) openChat(); };

  if (docked) return <button type="button" className="key-companion-dock" onClick={() => { setDocked(false); setExpression('celebrate'); showBubble(profile.name + ' is back and ready to help!'); }} aria-label={'Wake ' + profile.name} title={'Wake ' + profile.name}>💤 {profile.name}</button>;

  return (
    <div className="key-companion-root">
      {bubble.text && !chatOpen && (
        <div className="key-companion-bubble" role="status" aria-live="polite" style={{ left: Math.max(12, Math.min(window.innerWidth - 276, position.x - 178)), top: Math.max(12, position.y - 88) }}>
          <div className="flex items-center justify-between gap-3"><span className="key-companion-bubble-label">{profile.name} · your guide</span><button type="button" onClick={() => setBubble((b) => ({ ...b, text: '' }))} aria-label="Dismiss message">×</button></div>
          <p>{bubble.text}</p>
          {bubble.action && <button type="button" className="key-companion-action" onClick={bubble.action}>{bubble.actionLabel || 'Continue'}</button>}
        </div>
      )}

      <div ref={botRef} className="key-companion-bot" style={{ left: position.x, top: position.y }} aria-label={profile.name + ', your K.E.Y. companion'}>
        {monitoringState.showInAppAlert && <span className="key-companion-alert-dot" role="status" aria-label="New MAX monitoring report needs review" title="New MAX monitoring report needs review" />}
        <div className="key-companion-hitbox" role="button" tabIndex={0} aria-label={'Open chat with ' + profile.name + '. Drag to move.'} onPointerDown={handleDragStart} onPointerMove={handleDragMove} onPointerUp={handleDragEnd} onPointerCancel={handleDragEnd} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') openChat(); }}>
          <div className="key-companion-svg" dangerouslySetInnerHTML={{ __html: botSvg }} />
        </div>
      </div>

      <div className="key-companion-quick-controls">
        <button type="button" onClick={() => setDocked(true)} title="Put companion to sleep" aria-label="Dock companion">💤</button>
        <button type="button" onClick={() => { setChatOpen(true); setSettingsOpen(true); }} title={profile.name + ' settings'} aria-label="Companion settings">⚙</button>
      </div>

      {chatOpen && (
        <section className="key-companion-drawer" role="dialog" aria-modal="false" aria-label={'Chat with ' + profile.name}>
          <header>
            <div className="key-companion-avatar">✦</div>
            <div className="min-w-0 flex-1"><strong>{profile.name}</strong><span>Your K.E.Y. workspace guide</span></div>
            <button type="button" onClick={() => saveProfile({ ...profile, muted: !profile.muted })} aria-label={profile.muted ? 'Enable voice' : 'Mute voice'}>{profile.muted ? '🔇' : '🔊'}</button>
            <button type="button" onClick={closeChat} aria-label="Close companion chat">×</button>
          </header>
          {settingsOpen && (
            <div className="key-companion-settings">
              <label>Companion name<input maxLength={24} defaultValue={profile.name} onBlur={(event) => setName(event.target.value)} /></label>
              <div className="key-companion-setting-label">Core theme</div>
              <div className="key-companion-options"><button type="button" onClick={() => setTheme('ocean')}>🌊 Ocean</button><button type="button" onClick={() => setTheme('nebula')}>🌌 Nebula</button><button type="button" onClick={() => setTheme('solar')}>☀️ Solar</button></div>
              <div className="key-companion-setting-label">Accessories</div>
              <div className="key-companion-options"><button type="button" aria-pressed={profile.accessories.shades} onClick={() => toggleAccessory('shades')}>🕶️ Shades</button><button type="button" aria-pressed={profile.accessories.headphones} onClick={() => toggleAccessory('headphones')}>🎧 Headphones</button><button type="button" aria-pressed={profile.accessories.crown} onClick={() => toggleAccessory('crown')}>👑 Crown</button></div>
              <div className="key-companion-subscription">
                <div className="key-companion-setting-label">MAX subscription</div>
                <div className="key-companion-subscription-row"><strong>{maxSubscription.loading ? 'Checking plan…' : maxSubscription.error ? 'Status unavailable' : isMaxPro ? 'MAX Pro' : 'MAX Free'}</strong><span>{isMaxPro ? 'Active' : 'Optional upgrade'}</span></div>
                {!isMaxPro && <><p>Unlock workspace analysis, indexing, Watchtower, token reports and proactive monitoring.</p>{maxPriceLabel && <strong>{maxPriceLabel} / month</strong>}<button type="button" className="key-companion-upgrade-button" onClick={requestMaxCheckout} disabled={!maxSubscription.billingAvailable || checkoutLoading}>{checkoutLoading ? 'Opening checkout…' : 'Upgrade to MAX Pro'}</button></>}
                {isMaxPro && <p>Your MAX Pro access is active independently of your K.E.Y. workspace plan.</p>}
                {checkoutMessage && <small role="status">{checkoutMessage}</small>}
                {maxSubscription.error && <small role="status">{maxSubscription.error}</small>}
              </div>
              {isMaxPro && (
                <div className="key-companion-context-preference">
                  <div className="key-companion-setting-label">Workspace context in MAX chats</div>
                  <p>When enabled, MAX Pro can use the selected workspace's indexed metadata to answer workspace questions. Prompts, chat contents, credentials and generated source are excluded.</p>
                  <button type="button" aria-pressed={workspaceContextEnabled} onClick={toggleWorkspaceContext}>{workspaceContextEnabled ? 'Workspace context on' : 'Workspace context off'}</button>
                </div>
              )}
              {isMaxPro && (
                <div className="key-companion-monitoring-settings">
                  <div className="key-companion-setting-label">Background monitoring</div>
                  <p>MAX checks workspace metadata and recorded provider signals every six hours. You can pause it at any time.</p>
                  <button type="button" className="key-companion-upgrade-button" onClick={toggleMaxMonitoring} disabled={monitoringState.loading || monitoringState.saving}>{monitoringState.loading ? 'Loading monitoring…' : monitoringState.saving ? 'Saving…' : monitoringState.enabled ? 'Pause automatic monitoring' : 'Enable automatic monitoring'}</button>
                  <div className="key-companion-alert-preference">
                    <span>In-app alerts</span>
                    <button type="button" aria-pressed={monitoringState.notificationsEnabled} onClick={toggleMaxNotifications} disabled={monitoringState.loading || monitoringState.saving}>{monitoringState.notificationsEnabled ? 'On' : 'Muted'}</button>
                  </div>
                  <small>Muting alerts does not stop scheduled monitoring.</small>
                  {monitoringState.showInAppAlert && <small className="key-companion-alert-new">New monitoring report needs review</small>}
                  {monitoringState.lastScannedAt && <small>Last check: {new Date(monitoringState.lastScannedAt).toLocaleString()}</small>}
                  {monitoringState.nextRunAt && monitoringState.enabled && <small>Next scheduled check: {new Date(monitoringState.nextRunAt).toLocaleString()}</small>}
                  {monitoringState.error && <small role="status">{monitoringState.error}</small>}
                  {monitoringState.lastErrorCode && <small role="status">Last scan status: {monitoringState.lastErrorCode}</small>}
                </div>
              )}
              <button type="button" className="key-companion-subtle" onClick={() => setSettingsOpen(false)}>Done</button>
            </div>
          )}
          {upgradeOpen && !isMaxPro && (
            <div className="key-companion-max-upgrade">
              <div className="key-companion-intelligence-heading"><strong>Unlock MAX Pro</strong><span>Optional add-on</span></div>
              <p>Get deeper workspace intelligence, automatic indexing, Watchtower reviews, token reports and proactive monitoring. Your K.E.Y. subscription stays separate.</p>
              {maxPriceLabel ? <div className="key-companion-upgrade-price"><strong>{maxPriceLabel}</strong><span>/ month</span></div> : <p>MAX Pro pricing will be announced before checkout is enabled.</p>}
              <button type="button" className="key-companion-upgrade-button" onClick={requestMaxCheckout} disabled={!maxSubscription.billingAvailable || checkoutLoading}>{checkoutLoading ? 'Opening checkout…' : 'Upgrade to MAX Pro'}</button>
              <small>{maxSubscription.billingAvailable ? 'Checkout will open securely with the billing provider.' : 'Checkout is not connected yet. No payment will be taken.'}</small>
              {checkoutMessage && <small role="status">{checkoutMessage}</small>}
              <button type="button" className="key-companion-subtle" onClick={() => setUpgradeOpen(false)}>Maybe later</button>
            </div>
          )}
          {giftOpen && (
            <div className="key-companion-gifts">
              <span>Send a little gift</span>
              {[{ icon: '🔋', label: 'Energy Cell', points: 5 }, { icon: '🍩', label: 'Cyber Donut', points: 7 }, { icon: '🔑', label: 'Golden Key', points: 8 }, { icon: '💎', label: 'Blue Crystal', points: 10 }, { icon: '👑', label: 'Royal Crown', points: 12, crown: true }].map((gift) => <button key={gift.label} type="button" onClick={() => giveGift(gift)}><span>{gift.icon}</span><small>{gift.label}</small></button>)}
              <div className="key-companion-trust"><span>Companion bond</span><strong>{profile.trust}%</strong><i><b style={{ width: profile.trust + '%' }} /></i></div>
            </div>
          )}
          {monitoringState.lastScannedAt && monitoringState.report?.generatedAt && (
            <div className="key-companion-intelligence">
              <div className="key-companion-intelligence-heading"><strong>MAX Background Monitoring</strong><span>{monitoringState.enabled ? 'Scheduled review' : 'Monitoring paused'}</span></div>
              <p>Last checked {new Date(monitoringState.report.generatedAt).toLocaleString()} · {monitoringState.report.indexedItems} indexed metadata records</p>
              {monitoringState.report.index?.lastIndexedAt && <small>Index refreshed: {new Date(monitoringState.report.index.lastIndexedAt).toLocaleString()}</small>}
              {monitoringState.report.index?.atLimitSources?.length > 0 && <small role="status">Coverage is bounded: {monitoringState.report.index.atLimitSources.join(', ')} reached the 500-record per-source limit. Some older records may not be included.</small>}
              {monitoringState.report.index && monitoringState.report.index.completeWithinWindow === false && !monitoringState.report.index.atLimitSources?.length && <small role="status">Index coverage could not be confirmed as complete.</small>}
              {monitoringState.report.findings?.length ? monitoringState.report.findings.map((finding) => (
                <div className="key-companion-intelligence-usage" key={finding.id}>
                  <span>{finding.severity === 'warning' ? '⚠ ' : '• '}{finding.title}</span><small>{finding.detail}</small>
                </div>
              )) : <p>No findings were recorded in the latest monitoring window.</p>}
              {monitoringState.hasUnacknowledgedReport && <button type="button" className="key-companion-acknowledge" onClick={acknowledgeMaxReport} disabled={monitoringState.saving}>Mark report as reviewed</button>}
              {monitoringState.reportAcknowledged && <small className="key-companion-preview-note">You reviewed this exact report. A newer report will be marked as new.</small>}
              <small className="key-companion-preview-note">Read-only signals. MAX does not infer provider quotas or claim root causes.</small>
            </div>
          )}
          {analysisState.status === 'running' && (
            <div className="key-companion-intelligence">
              <strong>MAX · Workspace analysis</strong>
              <p>{analysisState.stage || 'Reviewing workspace'}…</p>
              <div className="key-companion-scan-track"><i /></div>
            </div>
          )}
          {analysisState.status === 'error' && (
            <div className="key-companion-intelligence key-companion-intelligence-error">
              <strong>Workspace analysis could not finish</strong><p>{analysisState.error}</p>
              <button type="button" onClick={startWorkspaceAnalysis}>Try again</button>
            </div>
          )}
          {analysisState.status === 'complete' && analysisState.report && (
            <div className="key-companion-intelligence">
              <div className="key-companion-intelligence-heading"><strong>MAX Workspace Analysis</strong><span>30-day activity · month-to-date usage</span></div>
              <p>Updated {new Date(analysisState.report.generatedAt).toLocaleString()} · {analysisState.report.index.indexedItems} indexed records</p>
              <div className="key-companion-intelligence-grid">
                <div><strong>{analysisState.report.summary.projects}</strong><small>Projects</small></div>
                <div><strong>{analysisState.report.summary.failedWorkflows}</strong><small>Failed workflows</small></div>
                <div><strong>{analysisState.report.summary.staleTasks}</strong><small>Stale tasks</small></div>
                <div><strong>{analysisState.report.summary.failedBuilds}</strong><small>Failed builds</small></div>
              </div>
              <div className="key-companion-intelligence-usage">
                <span>Usage this calendar month</span>
                <strong>{analysisState.report.summary.totalTokens.toLocaleString()} tokens</strong>
                <small>{analysisState.report.summary.usageEvents} events · {analysisState.report.summary.pricedEvents} priced · {analysisState.report.summary.unpricedEvents} unpriced</small>
              </div>
              {analysisState.report.findings.map((finding,index)=>(
                <div className="key-companion-intelligence-usage" key={finding.type+'-'+index}>
                  <span>{finding.severity==='warning'?'⚠ ':'• '}{finding.title}</span>
                  <small>{finding.detail}</small>
                </div>
              ))}
              <div className="key-companion-intelligence-usage">
                <span>Project overview</span>
                {analysisState.report.projects.slice(0,5).map((project)=>(
                  <small key={project.id}>{project.name}: {project.recentRuns} recent runs, {project.failedRuns} failed, {project.builds} builds</small>
                ))}
                {!analysisState.report.projects.length && <small>No project records were present in the indexed sample.</small>}
              </div>
              <div className="key-companion-intelligence-actions">
                <button type="button" onClick={exportWorkspaceAnalysis}>Export analysis CSV</button>
                <button type="button" onClick={startWorkspaceAnalysis}>Refresh analysis</button>
              </div>
              <small className="key-companion-preview-note">Read-only analysis. Workspace metadata uses a bounded index; no root causes or savings are invented. {analysisState.report.index.completeWithinWindow ? 'All indexed sources were below their record cap.' : 'At least one source reached its 500-record cap; findings may be incomplete.'}</small>
            </div>
          )}
          {watchtowerState.status === 'running' && (
            <div className="key-companion-intelligence">
              <strong>MAX Watchtower · workspace review</strong>
              <p>{watchtowerState.stage || 'Reviewing signals'}…</p>
              <div className="key-companion-scan-track"><i /></div>
            </div>
          )}
          {watchtowerState.status === 'error' && (
            <div className="key-companion-intelligence key-companion-intelligence-error">
              <strong>Watchtower could not finish</strong><p>{watchtowerState.error}</p>
              <button type="button" onClick={startWatchtower}>Try again</button>
            </div>
          )}
          {watchtowerState.status === 'complete' && watchtowerState.report && (
            <div className="key-companion-intelligence">
              <div className="key-companion-intelligence-heading"><strong>MAX Watchtower</strong><span>7-day review</span></div>
              <p>Reviewed {new Date(watchtowerState.report.generatedAt).toLocaleString()} · {watchtowerState.report.sources.usageEventsReturned} recent usage events</p>
              <div className="key-companion-intelligence-grid">
                <div><strong>{watchtowerState.report.findings.filter((item) => item.severity === 'warning').length}</strong><small>Warnings</small></div>
                <div><strong>{watchtowerState.report.failedWorkflows.length}</strong><small>Failed runs</small></div>
                <div><strong>{watchtowerState.report.providers.reduce((sum, item) => sum + item.observedRateLimits, 0)}</strong><small>429 signals</small></div>
                <div><strong>{watchtowerState.report.agents.filter((item) => item.activitySignal === 'no_recent_activity').length}</strong><small>No recent activity</small></div>
              </div>
              <div className="key-companion-intelligence-usage"><span>Provider quota visibility</span><strong>Unavailable</strong><small>{watchtowerState.report.quota.detail}</small></div>
              {watchtowerState.report.findings.map((finding, index) => (
                <div className="key-companion-intelligence-usage" key={finding.type + '-' + index}>
                  <span>{finding.severity === 'warning' ? '⚠ ' : '• '}{finding.title}</span>
                  <small>{finding.detail}{finding.evidence ? ' Evidence: ' + finding.evidence : ''}</small>
                </div>
              ))}
              <div className="key-companion-intelligence-actions">
                <button type="button" onClick={startWatchtower}>Refresh review</button>
                <button type="button" onClick={() => startTokenReport('week')}>Token report</button>
              </div>
              <small className="key-companion-preview-note">Read-only signals. Quota is never estimated from token consumption; agent inactivity is not treated as a health failure.</small>
            </div>
          )}
          {usageReportState.status === 'running' && (
            <div className="key-companion-intelligence">
              <strong>MAX · Token usage investigation</strong>
              <p>{usageReportState.stage || 'Preparing'}…</p>
              <div className="key-companion-scan-track"><i /></div>
            </div>
          )}
          {usageReportState.status === 'error' && (
            <div className="key-companion-intelligence key-companion-intelligence-error">
              <strong>Token report could not finish</strong><p>{usageReportState.error}</p>
              <button type="button" onClick={() => startTokenReport(usageReportState.period)}>Try again</button>
            </div>
          )}
          {usageReportState.status === 'complete' && usageReportState.report && (
            <div className="key-companion-intelligence">
              <div className="key-companion-intelligence-heading"><strong>Token usage report</strong><span>{usageReportState.period}</span></div>
              <p>{new Date(usageReportState.report.period.from).toLocaleDateString()} – {new Date(new Date(usageReportState.report.period.to).getTime() - 1).toLocaleDateString()} · {usageReportState.report.pagesRead} page(s) read</p>
              <div className="key-companion-intelligence-grid">
                <div><strong>{usageReportState.report.totals.totalTokens.toLocaleString()}</strong><small>Total tokens</small></div>
                <div><strong>{usageReportState.report.totals.events.toLocaleString()}</strong><small>Events</small></div>
                <div><strong>{usageReportState.report.totals.retriedEvents}</strong><small>Retries</small></div>
                <div><strong>{usageReportState.report.totals.failedEvents}</strong><small>Failures</small></div>
              </div>
              <div className="key-companion-intelligence-usage">
                <span>Known estimated cost</span>
                <strong>{usageReportState.report.totals.pricedEvents ? '$' + usageReportState.report.totals.knownEstimatedCostUsd.toFixed(6) : 'Not available'}</strong>
                <small>{usageReportState.report.totals.pricedEvents} priced · {usageReportState.report.totals.unpricedEvents} unpriced events</small>
              </div>
              {usageReportState.report.providerModels.slice(0, 5).map((item) => (
                <div className="key-companion-intelligence-usage" key={item.provider + item.modelId}>
                  <span>{item.provider} · {item.modelId}</span><strong>{item.totalTokens.toLocaleString()} tokens</strong>
                  <small>{item.events} events · {item.failedEvents} failed · {item.retriedEvents} retries</small>
                </div>
              ))}
              {usageReportState.report.findings.map((finding) => <p key={finding.type + finding.title}><strong>{finding.title}:</strong> {finding.detail}</p>)}
              <div className="key-companion-intelligence-actions">
                <button type="button" onClick={exportTokenReport}>Export CSV</button>
                <button type="button" onClick={() => startTokenReport(usageReportState.period)}>Refresh</button>
              </div>
              <small className="key-companion-preview-note">Evidence-based report. Retries are not automatically classified as waste; unpriced usage is excluded from the known cost subtotal. Provider quota availability is not assumed.</small>
            </div>
          )}
          {scanState.status === 'scanning' && (
            <div className="key-companion-intelligence">
              <strong>Workspace scan · read only</strong>
              <p>Reviewing {scanState.stage || 'workspace'}…</p>
              <div className="key-companion-scan-track"><i /></div>
            </div>
          )}
          {scanState.status === 'error' && (
            <div className="key-companion-intelligence key-companion-intelligence-error">
              <strong>Scan could not finish</strong><p>{scanState.error}</p>
              <button type="button" onClick={startWorkspaceScan}>Try again</button>
            </div>
          )}
          {scanState.status === 'complete' && scanState.report && (
            <div className="key-companion-intelligence">
              <div className="key-companion-intelligence-heading"><strong>Workspace intelligence</strong><span>Preview</span></div>
              <p>Verified snapshot · {new Date(scanState.report.generatedAt).toLocaleString()}</p>
              <div className="key-companion-intelligence-grid">
                <div><strong>{scanState.report.summary.providers}</strong><small>Providers</small></div>
                <div><strong>{scanState.report.summary.agents}</strong><small>Agents</small></div>
                <div><strong>{scanState.report.summary.workflows}</strong><small>Workflows</small></div>
                <div><strong>{scanState.report.summary.builds}</strong><small>Builds</small></div>
              </div>
              <div className="key-companion-intelligence-usage">
                <span>Known estimated cost</span><strong>{scanState.report.usage.knownEstimatedCostUsd === null ? 'Not available' : '$' + scanState.report.usage.knownEstimatedCostUsd.toFixed(6)}</strong>
                <small>{scanState.report.usage.pricedEvents} priced · {scanState.report.usage.unpricedEvents} unpriced usage events</small>
              </div>
              <div className="key-companion-intelligence-actions">
                <button type="button" onClick={copyWorkspaceReport}>Copy JSON</button>
                <button type="button" onClick={exportWorkspaceReport}>Export CSV</button>
                <button type="button" onClick={startWorkspaceScan}>Refresh</button>
              </div>
              <small className="key-companion-preview-note">Early preview: MAX Pro billing and subscription checks are not active. No charge is made.</small>
            </div>
          )}
          {indexState.status === 'scanning' && (
            <div className="key-companion-intelligence">
              <strong>MAX workspace index · read only</strong>
              <p>{indexState.stage || 'Reviewing workspace metadata'}…</p>
              <div className="key-companion-scan-track"><i /></div>
            </div>
          )}
          {indexState.status === 'error' && (
            <div className="key-companion-intelligence key-companion-intelligence-error">
              <strong>Workspace index could not finish</strong><p>{indexState.error}</p>
              <button type="button" onClick={startWorkspaceIndex}>Try again</button>
            </div>
          )}
          {indexState.status === 'complete' && indexState.report && (
            <div className="key-companion-intelligence">
              <div className="key-companion-intelligence-heading"><strong>Workspace index</strong><span>{indexState.report.completeWithinWindow ? 'Current snapshot' : 'Recent 500 per source'}</span></div>
              <p>Last indexed {new Date(indexState.report.lastIndexedAt).toLocaleString()} · {indexState.report.indexedItems.toLocaleString()} metadata records · SHA-256 fingerprint</p>
              <div className="key-companion-intelligence-grid">
                <div><strong>{indexState.report.counts.projects}</strong><small>Projects</small></div>
                <div><strong>{indexState.report.counts.agents}</strong><small>Agents</small></div>
                <div><strong>{indexState.report.counts.runs}</strong><small>Workflows</small></div>
                <div><strong>{indexState.report.counts.tasks}</strong><small>Tasks</small></div>
              </div>
              <div className="key-companion-intelligence-usage">
                <span>Changes since previous scan</span>
                <strong>+{indexState.report.changeTotals.added} · {indexState.report.changeTotals.updated} updated · {indexState.report.changeTotals.removed} no longer indexed</strong>
                <small>{indexState.report.counts.builds} builds · {indexState.report.counts.chatSessions} chat references · {indexState.report.counts.events} activity events · {indexState.report.counts.providers} provider connections</small>
              </div>
              <input value={indexQuery} onChange={(event) => setIndexQuery(event.target.value)} placeholder="Search indexed metadata…" aria-label="Search workspace index" />
              {indexQuery.trim() && (
                <div className="key-companion-index-results">
                  {searchWorkspaceIndex(indexState.report, indexQuery).slice(0, 8).map((item) => (
                    <div className="key-companion-intelligence-usage" key={item.type + item.id}>
                      <span>{item.type} · {item.label}</span><small>{item.status || item.id}</small>
                    </div>
                  ))}
                  {searchWorkspaceIndex(indexState.report, indexQuery).length === 0 && <small>No indexed metadata matched that search.</small>}
                </div>
              )}
              <div className="key-companion-intelligence-actions">
                <button type="button" onClick={startWorkspaceIndex} disabled={indexState.status === 'scanning'}>Refresh index</button>
              </div>
              <small className="key-companion-preview-note">Metadata only. A record leaving the 500-item window may be deleted or simply older than the indexed window. No prompts, instructions, chat titles or contents, credentials, or generated source files are indexed.</small>
            </div>
          )}
          <div className="key-companion-messages" aria-live="polite">{messages.slice(-30).map((message, index) => <div key={index + '-' + message.role} className={'key-companion-message ' + message.role}>{message.text}</div>)}{assistantState.status === 'running' && <div className="key-companion-message assistant key-companion-thinking">MAX is thinking…</div>}</div>
          <small className="key-companion-managed-note">{managedServiceState === 'checking' ? 'Checking MAX managed reasoning service…' : managedServiceState === 'ready' ? 'MAX managed reasoning is configured. It does not use your connected provider accounts or quotas.' : managedServiceState === 'not-configured' ? 'MAX managed reasoning is not configured yet. Guided help and reports remain available; MAX will not fall back to your provider credentials.' : 'MAX service status could not be checked. Guided help and reports remain available.'}</small>
          <div className="key-companion-shortcuts">
            <button type="button" onClick={() => sendMessage('connect providers')}>Providers</button><button type="button" onClick={startWorkspaceAnalysis} disabled={analysisState.status === 'running'}>{analysisState.status === 'running' ? 'Analyzing…' : isMaxPro ? 'Analyze workspace' : 'Analyze · Pro'}</button><button type="button" onClick={startWorkspaceScan} disabled={scanState.status === 'scanning'}>{scanState.status === 'scanning' ? 'Scanning…' : 'Workspace scan'}</button><button type="button" onClick={startWorkspaceIndex} disabled={indexState.status === 'scanning'}>{indexState.status === 'scanning' ? 'Indexing…' : isMaxPro ? 'Index workspace' : 'Index · Pro'}</button><button type="button" onClick={() => sendMessage('open agents')}>Agents</button><button type="button" onClick={startWatchtower} disabled={watchtowerState.status === 'running'}>{watchtowerState.status === 'running' ? 'Watching…' : isMaxPro ? 'Watchtower' : 'Watchtower · Pro'}</button><button type="button" onClick={() => startTokenReport('week')} disabled={usageReportState.status === 'running'}>{isMaxPro ? 'Token report' : 'Token report · Pro'}</button><button type="button" onClick={() => sendMessage('open usage')}>Usage</button><button type="button" onClick={() => setGiftOpen((value) => !value)}>🎁 Gifts</button><button type="button" onClick={() => setSettingsOpen((value) => !value)}>⚙ Settings</button>
          </div>
          <form className="key-companion-compose" onSubmit={(event) => { event.preventDefault(); sendMessage(draft); }}>
            <button type="button" onClick={startListening} aria-label="Use voice input" disabled={listening}>{listening ? '●' : '🎙️'}</button>
            <input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={'Ask ' + profile.name + ' for help…'} aria-label="Message companion" disabled={assistantState.status === 'running'} />
            <button type="submit" disabled={!draft.trim() || assistantState.status === 'running'}>Send</button>
          </form>
        </section>
      )}
    </div>
  );
}
