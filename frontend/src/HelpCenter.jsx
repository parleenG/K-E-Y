import React, { useMemo, useState } from 'react';
import {
  ArrowDown, ArrowRight, ArrowUpRight, BookOpen, CheckCircle2, CircleHelp,
  Clock3, ExternalLink, KeyRound, LifeBuoy, LockKeyhole, Search, ShieldAlert,
  ShieldCheck, Sparkles, Unplug, Workflow, XCircle
} from 'lucide-react';
import './help-center.css';
import './quiet-precision-help.css';

const sections = [
  { id: 'start', label: 'Getting started', icon: BookOpen },
  { id: 'connect', label: 'Connect a provider', icon: KeyRound },
  { id: 'models', label: 'Models & agents', icon: Workflow },
  { id: 'sessions', label: 'Sessions & reconnecting', icon: Clock3 },
  { id: 'security', label: 'Security & privacy', icon: ShieldCheck },
  { id: 'limits', label: 'Limitations', icon: ShieldAlert },
  { id: 'trouble', label: 'Troubleshooting', icon: LifeBuoy }
];

const providerDocs = [
  ['OpenAI', 'https://platform.openai.com/api-keys'],
  ['Anthropic', 'https://console.anthropic.com/settings/keys'],
  ['Google AI Studio', 'https://aistudio.google.com/app/apikey'],
  ['DeepSeek', 'https://platform.deepseek.com/api_keys'],
  ['Groq', 'https://console.groq.com/keys'],
  ['xAI', 'https://console.x.ai/'],
  ['Mistral', 'https://console.mistral.ai/api-keys/'],
  ['OpenRouter', 'https://openrouter.ai/keys'],
  ['Perplexity', 'https://www.perplexity.ai/settings/api']
];

const faqItems = [
  { q: 'Does connecting a provider give K.E.Y. a subscription to that provider?', a: 'No. You connect your own provider account and use its API access. K.E.Y. does not pool provider subscriptions or quotas. Provider usage and charges remain subject to that provider’s terms and billing.' },
  { q: 'Why can a provider show as connected but a task still fail?', a: 'A successful connection test only confirms that the provider endpoint accepted the test request at that time. A later task can still fail because of rate limits, model permissions, provider outages, insufficient account credits, or network problems.' },
  { q: 'Will all models shown in the catalogue be available to me?', a: 'No. Availability depends on the provider, your account, region, API access, and the model identifier. Use model discovery where available and check the provider’s own model catalogue.' },
  { q: 'Can I use local models?', a: 'Yes, where the local runtime is supported. The K.E.Y. backend/worker must be able to reach the configured runtime URL. “localhost” refers to the machine running the backend, not necessarily the phone or browser.' },
  { q: 'What happens if my provider rate-limits a request?', a: 'The task may wait, retry within configured limits, use an eligible fallback if routing allows it, or fail with a provider error. A fallback is not guaranteed and may use a different model or price.' }
];

function StepIllustration({ step }) {
  const scenes = {
    choose: (
      <div className="hc-window">
        <div className="hc-window-bar"><span /><span /><span /><b>Providers &amp; Models</b></div>
        <div className="hc-window-body">
          <div className="hc-provider-list"><div className="hc-provider active"><i>O</i><span>OpenAI</span><b>Selected</b></div><div className="hc-provider"><i>A</i><span>Anthropic</span></div><div className="hc-provider"><i>G</i><span>Google Gemini</span></div></div>
          <div className="hc-provider-detail"><small>PROVIDER</small><strong>OpenAI</strong><span>OpenAI-compatible API</span><div className="hc-input-line">https://api.openai.com/v1</div><div className="hc-muted-line">API key field appears below</div></div>
        </div>
      </div>
    ),
    key: (
      <div className="hc-window">
        <div className="hc-window-bar"><span /><span /><span /><b>Connect OpenAI</b></div>
        <div className="hc-window-body hc-key-scene"><small>API CREDENTIAL</small><strong>Paste your provider API key</strong><div className="hc-input-line"><span>••••••••••••••••••••</span><KeyRound size={13}/></div><div className="hc-callout"><LockKeyhole size={14}/> Use a key created in your provider account. Never share it in support chats.</div><div className="hc-action">Connect provider <ArrowRight size={13}/></div></div>
      </div>
    ),
    verify: (
      <div className="hc-window">
        <div className="hc-window-bar"><span /><span /><span /><b>Connection status</b></div>
        <div className="hc-verified"><CheckCircle2 size={27}/><strong>Connection verified</strong><span>Provider endpoint responded</span><div className="hc-status-pill">Connected</div></div>
      </div>
    )
  };
  return <div className="hc-illustration" aria-label={step === 'choose' ? 'Illustration of selecting a provider' : step === 'key' ? 'Illustration of entering an API key' : 'Illustration of a verified connection'}>{scenes[step]}</div>;
}

function GuideStep({ number, title, description, scene, children }) {
  return (
    <article className="hc-step">
      <div className="hc-step-copy"><span className="hc-step-number">{number}</span><div><h3>{title}</h3><p>{description}</p>{children}</div></div>
      {scene && <StepIllustration step={scene}/>}
    </article>
  );
}

export default function HelpCenter({ onOpenProviders }) {
  const [activeSection, setActiveSection] = useState('start');
  const [search, setSearch] = useState('');
  const [openFaq, setOpenFaq] = useState(0);

  const filteredSections = useMemo(() => sections.filter((section) => {
    const text = (section.label + ' ' + ({
      start: 'first time setup overview',
      connect: 'api key connect provider validation setup',
      models: 'model routing agent selection discovery',
      sessions: 'credential session expiration reconnect',
      security: 'privacy encrypted storage data security',
      limits: 'rate limits billing outages limitations',
      trouble: 'errors troubleshooting fix help'
    }[section.id] || '')).toLowerCase();
    return text.includes(search.trim().toLowerCase());
  }), [search]);

  const jumpTo = (id) => {
    setActiveSection(id);
    document.getElementById('hc-' + id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <section className="key-help min-w-0">
      <header className="hc-header">
        <div><div className="hc-eyebrow">K.E.Y. SUPPORT / DOCUMENTATION</div><h1>Help Center</h1><p>Clear, visual walkthroughs for connecting providers, using models, and understanding what can go wrong.</p></div>
        <div className="hc-header-icon"><BookOpen size={25}/></div>
      </header>

      <div className="hc-status-note">
        <div className="hc-status-note-icon"><ShieldAlert size={18}/></div>
        <div><strong>Credential architecture notice</strong><p>Provider credentials use a shared volatile Redis-compatible broker with a 24-hour sliding expiry. API keys are not written to PostgreSQL or task queues. If the broker restarts, its in-memory sessions are lost and providers must be reconnected.</p></div>
      </div>

      <div className="hc-layout">
        <aside className="hc-sidebar">
          <label className="hc-search"><Search size={15}/><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search help topics" aria-label="Search help topics"/>{search && <button type="button" onClick={() => setSearch('')} aria-label="Clear search"><X size={13}/></button>}</label>
          <nav aria-label="Help topics">
            {filteredSections.map((section) => {const Icon = section.icon;return <button key={section.id} type="button" onClick={() => jumpTo(section.id)} className={activeSection === section.id ? 'active' : ''}><Icon size={15}/><span>{section.label}</span><ArrowRight size={13}/></button>;})}
            {filteredSections.length === 0 && <p className="hc-no-results">No matching topics. Try “connect”, “session”, or “rate limit”.</p>}
          </nav>
          <div className="hc-sidebar-help"><CircleHelp size={17}/><strong>Still stuck?</strong><p>Check the error message first, then use the troubleshooting steps below.</p><button type="button" onClick={() => jumpTo('trouble')}>Troubleshoot <ArrowRight size={13}/></button></div>
        </aside>

        <main className="hc-content">
          <section id="hc-start" className="hc-section">
            <div className="hc-section-kicker">01 / START HERE</div><h2>How K.E.Y. connects to your AI tools</h2><p className="hc-lead">K.E.Y. coordinates the providers and models you choose. You bring your own provider account and API access; K.E.Y. handles orchestration and task coordination.</p>
            <div className="hc-flow"><div><KeyRound size={18}/><b>Your provider key</b><span>Your account and billing</span></div><ArrowRight className="hc-flow-arrow"/><div><Workflow size={18}/><b>K.E.Y. orchestration</b><span>Plans and routes tasks</span></div><ArrowRight className="hc-flow-arrow"/><div><Sparkles size={18}/><b>AI models &amp; agents</b><span>Execute assigned work</span></div></div>
            <div className="hc-tip"><CheckCircle2 size={16}/><p><strong>Before you begin:</strong> create an API key with your chosen provider, confirm API access is enabled, and check whether your account has billing or usage restrictions.</p></div>
          </section>

          <section id="hc-connect" className="hc-section">
            <div className="hc-section-kicker">02 / PROVIDER SETUP</div><h2>Connect your first provider</h2><p className="hc-lead">Follow these steps in the Providers &amp; Models workspace. The visual panels are walkthrough illustrations of the controls and flow.</p>
            <div className="hc-steps">
              <GuideStep number="1" title="Open Providers & Models" description="Use the left navigation in K.E.Y. and open Providers & Models. Choose the provider you want to connect from the catalogue." scene="choose"/>
              <GuideStep number="2" title="Create and enter your API key" description="Open the provider’s official developer console, create an API key, then paste it into the API credential field in K.E.Y. Do not paste keys into chat, screenshots, or support messages.">
                <div className="hc-doc-links">{providerDocs.map(([name, url]) => <a key={name} href={url} target="_blank" rel="noreferrer">{name}<ExternalLink size={11}/></a>)}</div>
              </GuideStep>
              <GuideStep number="3" title="Connect and verify" description="Select Connect provider. K.E.Y. sends the credential to its backend, validates the provider connection, and displays the result. If validation fails, read the error before retrying." scene="key"/>
              <GuideStep number="4" title="Confirm the status" description="A successful test should show the provider as connected. A saved connection is not a guarantee that every model is available or that every future request will succeed." scene="verify"/>
            </div>
            <button type="button" className="hc-primary-action" onClick={onOpenProviders}>Open Providers &amp; Models <ArrowUpRight size={15}/></button>
          </section>

          <section id="hc-models" className="hc-section">
            <div className="hc-section-kicker">03 / USING MODELS</div><h2>Choose models and assign agents</h2>
            <ol className="hc-numbered-list"><li><b>Discover models.</b> In a provider’s detail panel, use model discovery where supported. Some providers expose account-specific model availability.</li><li><b>Enable only what you need.</b> Use the model routing list to enable or disable models for orchestration.</li><li><b>Configure agents.</b> Open Agents, choose a specialist, and set its preferred provider/model or leave routing on automatic where supported.</li><li><b>Run a task.</b> Submit an objective in Orchestrator. K.E.Y. plans the work and assigns tasks according to the available agents, provider connections, and routing configuration.</li></ol>
            <div className="hc-tip"><Workflow size={16}/><p><strong>Tip:</strong> Keep at least one verified model enabled for each capability you rely on. If a task requires a model that is unavailable, the relevant task can fail or use an eligible configured fallback.</p></div>
          </section>

          <section id="hc-sessions" className="hc-section">
            <div className="hc-section-kicker">04 / SESSION LIFECYCLE</div><h2>Sessions, expiry, and reconnecting</h2>
            <div className="hc-future-note"><Clock3 size={18}/><div><strong>Zero-persistence reconnect flow — active</strong><p>K.E.Y. keeps credentials in a shared volatile broker for 24 hours. Provider requests and active-app heartbeats renew the expiry. Closing the app does not immediately disconnect providers: reopening within the remaining session lifetime should work. If 24 hours pass without renewal, or the broker restarts, reconnect the provider.</p></div></div>
            <h3>What the future reconnect flow should look like</h3>
            <ol className="hc-numbered-list"><li>Open Providers &amp; Models and find the provider marked <b>Session expired</b>.</li><li>Select <b>Reconnect</b> and enter a fresh provider API key.</li><li>K.E.Y. validates the key and starts a new temporary credential session.</li><li>Wait for the provider to show <b>Connected</b>, then retry the failed task if needed.</li></ol>
            <p className="hc-small-note">If a session is active, the provider list shows Connected and its session is renewed while K.E.Y. is actively used. A broker restart clears all sessions. PostgreSQL keeps only provider metadata, so K.E.Y. cannot restore an API key after that restart.</p>
          </section>

          <section id="hc-security" className="hc-section">
            <div className="hc-section-kicker">05 / SECURITY</div><h2>Credential handling and privacy</h2>
            <div className="hc-security-grid"><div><LockKeyhole size={19}/><b>Current implementation</b><p>Provider credentials are sent to the backend over HTTPS and held in a volatile shared broker. They are not stored in PostgreSQL, task queue payloads, browser storage, or permanent application files.</p></div><div><ShieldCheck size={19}/><b>Storage boundary</b><p>Redis-compatible broker storage is configured with RDB snapshots and append-only persistence disabled. Sessions expire after 24 hours of inactivity and are deleted on disconnect. Broker restart clears active sessions.</p></div></div>
            <p className="hc-small-note">Never share API keys in screenshots, logs, issue reports, public repositories, or support conversations. Rotate a key with the provider if you believe it has been exposed.</p>
          </section>

          <section id="hc-limits" className="hc-section">
            <div className="hc-section-kicker">06 / KNOW THE LIMITS</div><h2>What K.E.Y. cannot guarantee</h2>
            <ul className="hc-limit-list"><li><b>Provider availability:</b> external providers can have outages, maintenance, or network failures.</li><li><b>Model access:</b> a model may be unavailable for your account, region, plan, or API permissions.</li><li><b>Rate limits and billing:</b> each provider sets its own quotas, usage limits, and charges. K.E.Y. does not remove those limits.</li><li><b>Fallbacks:</b> another provider is used only if a compatible connection and model are configured and fallback policy permits it.</li><li><b>Local runtimes:</b> local models must be reachable from the backend/worker host; a browser’s localhost is not automatically the server’s localhost.</li><li><b>Credential sessions:</b> the planned ephemeral design can lose active sessions after expiry or broker restart, requiring reconnection.</li></ul>
          </section>

          <section id="hc-trouble" className="hc-section">
            <div className="hc-section-kicker">07 / FIX A PROBLEM</div><h2>Troubleshooting</h2>
            <div className="hc-trouble-list"><div><XCircle size={17}/><div><b>Invalid API key or authentication failed</b><p>Check that the key belongs to the selected provider, has not been revoked, and was copied without extra spaces. Create a new key in the provider console if needed.</p></div></div><div><XCircle size={17}/><div><b>Connected, but model request fails</b><p>Check model ID access, provider credits, rate limits, region restrictions, and the provider’s status page. Try a model your account can access.</p></div></div><div><XCircle size={17}/><div><b>Rate limit or quota exceeded</b><p>Wait for the provider’s reset window or review its usage and billing settings. Repeated retries may make the problem worse.</p></div></div><div><XCircle size={17}/><div><b>Local model endpoint unreachable</b><p>Confirm the local runtime is running and that the K.E.Y. backend/worker can reach the configured host and port. Do not assume localhost refers to the same device in every deployment.</p></div></div><div><Unplug size={17}/><div><b>Provider connection disappeared</b><p>Refresh the provider list and inspect the displayed status. In the future ephemeral design, reconnect when the credential session expires; that session workflow is not active in this preview yet.</p></div></div></div>
            <div className="hc-faq"><h3>Frequently asked questions</h3>{faqItems.map((item, index) => <div className="hc-faq-item" key={item.q}><button type="button" onClick={() => setOpenFaq(openFaq === index ? -1 : index)} aria-expanded={openFaq === index}><span>{item.q}</span><ArrowDown className={openFaq === index ? 'rotated' : ''} size={15}/></button>{openFaq === index && <p>{item.a}</p>}</div>)}</div>
          </section>

          <footer className="hc-footer"><ShieldCheck size={16}/><span>The credential broker refuses to start storing sessions unless Redis reports RDB snapshots and append-only persistence disabled. Production must also restrict broker network access and use TLS.</span></footer>
        </main>
      </div>
    </section>
  );
}
