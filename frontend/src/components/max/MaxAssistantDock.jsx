import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { Activity, ArrowUpRight, Box, Command, Mic, MicOff, Send, Server, Volume2, VolumeX, X } from 'lucide-react';
const Max3DCharacter = lazy(() => import('./Max3DCharacter.jsx').then((module) => ({ default: module.Max3DCharacter })));

function MaxCharacterFallback({ size = 220 }) {
  return (
    <div
      role="img"
      aria-label="MAX character loading"
      className="flex items-center justify-center rounded-full border border-slate-200 bg-gradient-to-b from-sky-50 to-slate-100 text-3xl font-semibold text-slate-500 shadow-inner"
      style={{ width: size * 0.72, height: size * 0.72 }}
    >
      M
    </div>
  );
}

const SHORTCUTS = [
  { id: 'orchestrator', label: 'Orchestrator', description: 'Start a task', icon: Command },
  { id: 'providers', label: 'Providers & Models', description: 'Manage AI connections', icon: Server },
  { id: 'my-builds', label: 'My Builds', description: 'Open saved outputs', icon: Box },
  { id: 'agents', label: 'Agents', description: 'View your workforce', icon: Activity }
];

function getSpeechRecognition() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

function resolveShortcut(raw) {
  const command = raw.trim().toLowerCase();
  const matchers = [
    { id: 'my-builds', words: ['my builds', 'builds', 'projects', 'outputs'] },
    { id: 'providers', words: ['provider', 'providers', 'models', 'connections'] },
    { id: 'agents', words: ['agent', 'agents', 'workforce', 'topology'] },
    { id: 'orchestrator', words: ['orchestrator', 'new task', 'start a task'] }
  ];
  return matchers.find((item) => item.words.some((word) => command === word || command.includes(`open ${word}`)));
}

export default function MaxAssistantDock({ onNavigate, onSubmitObjective, canOrchestrate = false }) {
  const [open, setOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [thinking, setThinking] = useState(false);
  const [characterState, setCharacterState] = useState('idle');
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState([
    { id: 'welcome', role: 'max', text: 'Hello. I’m MAX. I can take an objective to the K.E.Y. Orchestrator or open a workspace area for you.' }
  ]);
  const recognitionRef = useRef(null);
  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, open]);

  useEffect(() => () => {
    recognitionRef.current?.stop?.();
    if (typeof window !== 'undefined') window.speechSynthesis?.cancel?.();
  }, []);

  const speak = (text) => {
    if (!voiceEnabled || typeof window === 'undefined' || !window.speechSynthesis || typeof window.SpeechSynthesisUtterance !== 'function') return;
    window.speechSynthesis.cancel();
    const utterance = new window.SpeechSynthesisUtterance(text);
    utterance.rate = 0.96;
    utterance.pitch = 1.08;
    utterance.volume = 0.92;
    utterance.onstart = () => setCharacterState('speaking');
    utterance.onend = () => setCharacterState('idle');
    utterance.onerror = () => setCharacterState('idle');
    window.speechSynthesis.speak(utterance);
  };

  const addMaxMessage = (text) => {
    setMessages((previous) => [...previous, { id: `max-${Date.now()}-${previous.length}`, role: 'max', text }]);
    speak(text);
  };

  const navigate = (tab, label) => {
    onNavigate?.(tab);
    addMaxMessage(`Opening ${label}.`);
    setOpen(false);
  };

  const submitMessage = async (raw) => {
    const objective = String(raw || '').trim();
    if (!objective || thinking) return;
    setInput('');
    setMessages((previous) => [...previous, { id: `user-${Date.now()}`, role: 'user', text: objective }]);

    const shortcut = resolveShortcut(objective);
    if (shortcut) {
      const target = SHORTCUTS.find((item) => item.id === shortcut.id);
      navigate(shortcut.id, target?.label || shortcut.id);
      return;
    }

    const isBuildObjective = /^(build|create|develop|implement|generate|make|execute|run)\b/i.test(objective)
      || /\b(please|could you|can you)\s+(build|create|develop|implement|generate)\b/i.test(objective)
      || /\bi want you to\s+(build|create|develop|implement|generate)\b/i.test(objective);

    if (isBuildObjective) {
      if (!canOrchestrate || typeof onSubmitObjective !== 'function') {
        addMaxMessage('Sign in to an available K.E.Y. workspace before I can hand a build objective to the Orchestrator.');
        return;
      }
      setCharacterState('thinking');
      onNavigate?.('orchestrator');
      setOpen(false);
      try {
        addMaxMessage('I’m submitting that objective to the K.E.Y. Orchestrator. I’ll confirm once it has finished handling the request.');
        const submitted = await Promise.resolve(onSubmitObjective({ objective, attachments: [], buildId: null }));
        setCharacterState('idle');
        if (submitted === false) {
          addMaxMessage('The Orchestrator could not complete the submission. Check its workspace for details, then try again.');
          return;
        }
        addMaxMessage('The Orchestrator has finished handling that objective. Check its workspace for the run status and output.');
      } catch (error) {
        setCharacterState('idle');
        addMaxMessage(error?.message || 'I couldn’t hand that objective to the Orchestrator. Please try again from its workspace.');
      }
      return;
    }

    if (!canOrchestrate) {
      addMaxMessage('Sign in and make sure the K.E.Y. backend is available before starting a conversation with me.');
      return;
    }

    const history = [
      ...messages.slice(-10).map((message) => ({
        role: message.role === 'user' ? 'user' : 'assistant',
        content: message.text
      })),
      { role: 'user', content: objective }
    ];
    setThinking(true);
    setCharacterState('thinking');
    try {
      const response = await fetch('/api/v1/max/chat', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: history })
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        const error = new Error(body?.error?.message || 'MAX could not complete this response.');
        error.code = body?.error?.code;
        throw error;
      }
      const reply = typeof body.reply === 'string' ? body.reply.trim() : '';
      if (!reply) throw new Error('MAX returned an empty response.');
      addMaxMessage(reply);
    } catch (error) {
      const message = error.code === 'MAX_INFERENCE_NOT_CONFIGURED'
        ? 'My independent reasoning service is not connected yet. I can still open workspace areas and hand build objectives to the Orchestrator.'
        : error.message || 'I could not complete that response. Please try again.';
      addMaxMessage(message);
    } finally {
      setThinking(false);
      setCharacterState('idle');
    }
  };

  const startListening = () => {
    const Recognition = getSpeechRecognition();
    if (!Recognition) {
      addMaxMessage('Voice input is not supported by this browser. You can still type to me.');
      return;
    }
    recognitionRef.current?.stop?.();
    const recognition = new Recognition();
    recognition.lang = typeof navigator !== 'undefined' ? (navigator.language || 'en-US') : 'en-US';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onstart = () => {
      setListening(true);
      setCharacterState('listening');
    };
    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      setListening(false);
      setCharacterState('thinking');
      void submitMessage(transcript);
    };
    recognition.onerror = () => {
      setListening(false);
      setCharacterState('idle');
      addMaxMessage('I couldn’t hear that clearly. Please try again or type your request.');
    };
    recognition.onend = () => {
      setListening(false);
      setCharacterState((current) => current === 'listening' ? 'idle' : current);
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      setListening(false);
      setCharacterState('idle');
      addMaxMessage('The microphone could not start. Check browser microphone permission and try again.');
    }
  };

  const stopListening = () => {
    recognitionRef.current?.stop?.();
    setListening(false);
    setCharacterState('idle');
  };

  return (
    <>
      {open ? (
        <section
          role="dialog"
          aria-modal="false"
          aria-labelledby="key-max-title"
          className="fixed inset-x-2 bottom-2 z-[60] mx-auto flex h-[min(820px,calc(100dvh-16px))] w-auto max-w-[720px] flex-col overflow-hidden rounded-[30px] border border-slate-200 bg-white shadow-[0_28px_100px_rgba(15,23,42,0.28)] sm:inset-x-auto sm:bottom-4 sm:right-4 sm:w-[min(720px,calc(100vw-32px))]"
        >
          <header className="flex shrink-0 items-center justify-between border-b border-slate-100 px-4 py-3 sm:px-5">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-slate-950 text-white text-sm font-semibold tracking-wide">M</span>
              <div>
                <h2 id="key-max-title" className="text-sm font-semibold tracking-wide text-slate-950">MAX</h2>
                <p className="text-[11px] text-slate-500">K.E.Y. workspace companion</p>
              </div>
              <span className="ml-1 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-1 text-[10px] font-medium text-emerald-700">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Ready
              </span>
            </div>
            <button type="button" onClick={() => { stopListening(); setOpen(false); }} aria-label="Close MAX" className="rounded-xl p-2 text-slate-500 hover:bg-slate-100">
              <X size={19} />
            </button>
          </header>

          <div className="grid min-h-0 flex-1 grid-rows-[minmax(190px,36%)_1fr] bg-[radial-gradient(ellipse_at_50%_0%,#eef6fb_0%,#ffffff_64%)] sm:grid-rows-[minmax(220px,40%)_1fr]">
            <div className="relative flex min-h-0 items-center justify-center overflow-hidden border-b border-slate-100 px-3">
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-blue-50/60 to-transparent" />
              <div className="relative z-10 flex h-full w-full items-center justify-center gap-2 sm:gap-6">
                <div className="flex h-full w-[42%] max-w-[270px] items-center justify-center">
                  <Suspense fallback={<MaxCharacterFallback size={220} />}>
                    <Max3DCharacter size={220} quality="auto" emotion={characterState === 'thinking' ? 'serious' : characterState === 'speaking' ? 'happy' : 'idle'} state={characterState} />
                  </Suspense>
                </div>
                <div className="max-w-[250px] flex-1 py-3">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-blue-700">Personal workspace companion</p>
                  <h3 className="mt-2 text-xl font-semibold tracking-tight text-slate-950 sm:text-2xl">At your service.</h3>
                  <p className="mt-2 text-xs leading-relaxed text-slate-600 sm:text-sm">
                    Ask me questions about K.E.Y. or general topics. For build objectives, I’ll hand the work to the Orchestrator.
                  </p>
                  <div className="mt-3 inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white/80 px-2.5 py-1.5 text-[10px] text-slate-600">
                    <span className={`h-2 w-2 rounded-full ${characterState === 'listening' ? 'animate-pulse bg-emerald-500' : characterState === 'thinking' ? 'animate-pulse bg-amber-500' : 'bg-slate-400'}`} />
                    {characterState === 'listening' ? 'Listening' : characterState === 'thinking' ? 'Thinking' : characterState === 'speaking' ? 'Speaking' : 'Standing by'}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex min-h-0 flex-col">
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4 sm:px-5">
                {messages.map((message) => (
                  <div key={message.id} className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed sm:text-sm ${message.role === 'user' ? 'rounded-br-md bg-slate-900 text-white' : 'rounded-bl-md border border-slate-200 bg-slate-50 text-slate-700'}`}>
                      {message.text}
                    </div>
                  </div>
                ))}
                {thinking && <div className="max-w-[88%] rounded-2xl rounded-bl-md border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs italic text-slate-500">MAX is thinking…</div>}
                <div ref={messagesEndRef} />
              </div>

              <div className="shrink-0 border-t border-slate-100 bg-white p-3 sm:p-4">
                <form onSubmit={(event) => { event.preventDefault(); void submitMessage(input); }} className="flex items-end gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-2 focus-within:border-blue-400 focus-within:bg-white">
                  <textarea
                    ref={inputRef}
                    value={input}
                    onChange={(event) => setInput(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !event.shiftKey) {
                        event.preventDefault();
                        void submitMessage(input);
                      }
                    }}
                    rows={2}
                    aria-label="Message MAX"
                    placeholder="Tell MAX what you want to do…"
                    className="max-h-24 min-h-10 flex-1 resize-none bg-transparent px-2 py-2 text-sm text-slate-900 outline-none placeholder:text-slate-400"
                  />
                  <button type="button" onClick={listening ? stopListening : startListening} aria-label={listening ? 'Stop listening' : 'Talk to MAX'} className={`mb-0.5 rounded-xl p-2.5 transition ${listening ? 'bg-rose-50 text-rose-600' : 'text-slate-600 hover:bg-slate-200'}`}>
                    {listening ? <MicOff size={18} /> : <Mic size={18} />}
                  </button>
                  <button type="submit" disabled={!input.trim() || thinking} aria-label="Send to MAX" className="mb-0.5 rounded-xl bg-blue-600 p-2.5 text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40">
                    <Send size={17} />
                  </button>
                </form>
                <div className="mt-2 flex items-center justify-between gap-3 px-1">
                  <p className="text-[10px] text-slate-400">MAX answers through its separate managed service; build execution stays with the Orchestrator.</p>
                  <button type="button" onClick={() => setVoiceEnabled((value) => !value)} aria-label={voiceEnabled ? 'Mute MAX' : 'Enable MAX voice'} className="inline-flex shrink-0 items-center gap-1.5 text-[10px] font-medium text-slate-500 hover:text-slate-800">
                    {voiceEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
                    {voiceEnabled ? 'Voice on' : 'Voice off'}
                  </button>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {SHORTCUTS.map(({ id, label, icon: Icon }) => (
                    <button key={id} type="button" onClick={() => navigate(id, label)} className="inline-flex min-w-0 items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-2 py-2 text-[10px] font-medium text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 sm:text-xs">
                      <Icon size={14} /> <span className="truncate">{label}</span> <ArrowUpRight size={11} className="opacity-50" />
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-expanded={false}
          aria-label="Open MAX assistant"
          className="fixed bottom-4 right-3 z-[60] flex h-[136px] w-[116px] flex-col items-center justify-center overflow-hidden rounded-[24px] border border-slate-200 bg-white/95 px-2 pb-2 pt-0 text-center shadow-[0_10px_34px_rgba(15,23,42,0.18)] backdrop-blur transition hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600"
        >
          <span className="flex h-[102px] w-full items-center justify-center overflow-hidden">
            <span aria-hidden="true" className="flex h-[76px] w-[76px] items-center justify-center rounded-full border border-slate-200 bg-gradient-to-b from-sky-50 to-slate-100 text-2xl font-semibold text-slate-500 shadow-inner">M</span>
          </span>
          <span className="text-xs font-semibold tracking-wide text-slate-950">MAX</span>
          <span className="text-[9px] text-slate-500">Tap to talk</span>
        </button>
      )}
    </>
  );
}
