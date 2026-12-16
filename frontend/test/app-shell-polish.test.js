import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
const toastContext = await readFile(new URL('../src/context/ToastContext.jsx', import.meta.url), 'utf8');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const styles = await readFile(new URL('../src/app-shell-polish.css', import.meta.url), 'utf8');
const integrationStyles = await readFile(new URL('../src/integrations-workspace.css', import.meta.url), 'utf8');
const themeTokens = await readFile(new URL('../src/index.css', import.meta.url), 'utf8');
const hybridStyles = await readFile(new URL('../src/hybrid-operations.css', import.meta.url), 'utf8');

test('K.E.Y. app shell uses its own product identity', () => {
  assert.match(app, /K\.E\.Y\./);
  assert.doesNotMatch(app, />\s*RX\s*</);
  assert.match(html, /<title>K\.E\.Y\./);
  assert.match(html, /K\.E\.Y\. — AI multi-agent orchestration workspace/);
});

test('Help Center is split into an on-demand frontend chunk', () => {
  assert.match(app, /lazy\(\(\) => import\('\.\/HelpCenter\.jsx'\)\)/);
  assert.match(app, /<Suspense fallback=/);
});

test('mobile navigation is a keyboard-accessible modal drawer', () => {
  for (const fragment of [
    'role="dialog"',
    'aria-modal="true"',
    'aria-label="Main navigation"',
    'mobileNavPanelRef',
    'mobileNavCloseRef',
    "event.key === 'Escape'",
    "event.key !== 'Tab'",
    'aria-expanded={mobileNavOpen}',
    "aria-current={active ? 'page' : undefined}"
  ]) assert.ok(app.includes(fragment), 'missing mobile navigation behavior: ' + fragment);
});

test('pricing navigation is removed and GitHub Skills & Plugins is discoverable', () => {
  assert.doesNotMatch(app, /id: 'billing'|Plans & Billing|BillingAndPlansWorkspace/);
  assert.match(app, /id: 'skills-plugins', label: 'GitHub Skills & Plugins'/);
  assert.match(app, /activeTab === 'skills-plugins'/);
  assert.match(app, /function SkillsPluginsWorkspace\(/);
  assert.match(app, /Not connected in K\.E\.Y\./);
});

test('navigation groups existing sections while retaining the flat command palette index', () => {
  for (const label of ['Workspace', 'Execution', 'Insights', 'Account']) assert.ok(app.includes(`label: '${label}'`));
  assert.match(app, /navGroups\.map/);
  assert.match(app, /navItems=\{navItems\}[\s\S]*?onNavigate=\{setActiveTab\}/);
  assert.match(app, /filteredProjects = projects\.filter/);
  assert.match(app, /showNewChat = matchesQuery/);
  assert.match(app, /aria-label="Search pages, projects, and actions"/);
  assert.match(app, /No pages, projects, or actions match/);
});

test('header exposes backend availability without claiming sync while signed out', () => {
  assert.match(app, /role="status"/);
  assert.match(app, /backendOnline \? \(authUser \? 'Workspace connected' : 'API online'\) : 'Standalone mode'/);
  assert.match(app, /Sign in to sync workspace data/);
  assert.match(app, /hidden sm:inline text-xs font-semibold text-slate-900 truncate/);
  assert.match(app, /max-w-\[110px\] sm:max-w-\[200px\]/);
  assert.match(styles, /button\[aria-label\] \{ min-width: 2\.75rem; min-height: 2\.75rem; \}/);
});

test('shared dialogs and task inspector expose modal semantics and dismiss controls', () => {
  assert.ok((app.match(/aria-modal="true"/g) || []).length >= 4);
  assert.match(app, /aria-label="Command palette"/);
  assert.match(app, /aria-label="Provider credential session"/);
  assert.match(app, /aria-label=\{fullPage \? 'Sign in to K\.E\.Y\.' : 'Account and age verification'\}/);
  assert.match(app, /key-task-inspector/);
  assert.match(app, /function useDialogKeyboard\(isOpen, onClose\)/);
  assert.match(app, /event\.key === 'Escape'/);
  assert.match(app, /event\.shiftKey && \(document\.activeElement === firstItem/);
  assert.match(app, /previousFocus\.focus\(\)/);
  assert.match(styles, /text-white.*var\(--key-ink\)/);
  assert.match(styles, /text-slate-300.*var\(--key-ink\)/);
  assert.match(styles, /text-slate-500"\] \{ color: var\(--key-muted\) !important/);
});

test('app shell styles preserve focus visibility and reduced-motion preferences', () => {
  assert.match(styles, /:focus-visible/);
  assert.match(styles, /prefers-reduced-motion: reduce/);
  assert.match(app, /role="region" aria-label="Privacy and storage notice"/);
  assert.match(toastContext, /toast\.type === 'error' \? 'alert' : 'status'/);
  assert.match(styles, /key-toast--with-notice/);
});

test('session restoration is independent of health-check and has bounded timeouts', () => {
  const effectStart = app.indexOf("fetch('/api/v1/health', { signal: healthController.signal })");
  const sessionStart = app.indexOf("fetch('/api/v1/auth/me', {");
  assert.ok(effectStart >= 0 && sessionStart > effectStart);
  const healthRequest = app.slice(effectStart, sessionStart);
  assert.match(healthRequest, /\.catch\(\(\) => \{/);
  assert.match(app.slice(sessionStart, app.indexOf("  }, [activeProjectId, authUser?.id]);", sessionStart)), /credentials: 'include'/);
  assert.match(app, /setTimeout\(\(\) => healthController\.abort\(\), 6000\)/);
  assert.match(app, /setTimeout\(\(\) => sessionController\.abort\(\), 8000\)/);
  assert.match(app, /\.finally\(\(\) => \{\s*clearTimeout\(sessionTimeout\);\s*if \(!cancelled\) setAuthCheckComplete\(true\);/);
});


test('integration workspace uses a valid escaped utility selector', () => {
  assert.match(integrationStyles, /\.max-h-\\\[620px\\\]/);
  assert.doesNotMatch(integrationStyles, /\.max-h-\\\\\[620px\\\\\]/);
});


test('dark mode uses a coherent product palette across shared components',()=>{
  for(const token of [
    '--key-canvas: #0b1220',
    '--key-surface: #111c2d',
    '--key-sidebar: #0f1929',
    '--key-ink: #e6edf7',
    '--key-muted: #98a7ba',
    '--key-border: #29374a'
  ]) assert.ok(themeTokens.includes(token),'missing dark theme token: '+token);
  assert.match(themeTokens,/html\[data-key-theme="dark"\]/);
  assert.ok(styles.includes('html[data-key-theme="dark"] .key-app'));
  assert.match(hybridStyles,/\.key-app\[data-theme="dark"\]/);
  assert.ok(hybridStyles.includes('--key-canvas: #0b1220'));
  assert.ok(themeTokens.includes('--key-attention-strong: #f4d69b'));
  for(const section of ['.key-orchestrator','.key-builds','.key-help']) assert.ok(styles.includes(section));
  assert.doesNotMatch(styles,/\.max-panel|\.max-message|\.max-composer/);
  assert.match(styles,/html\[data-key-theme="dark"\] \.key-auth-gate/);
  assert.match(styles,/html\[data-key-theme="dark"\] \.key-auth-dialog--page/);
});
