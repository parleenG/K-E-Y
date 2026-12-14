import React, { useEffect, useRef, useState } from 'react';
import { Activity, Box, Command, Mic, MicOff, Server, Volume2, VolumeX, X } from 'lucide-react';
import { Max3DCharacter } from './Max3DCharacter.jsx';

const SHORTCUTS = [
  { id: 'orchestrator', label: 'Orchestrator', description: 'Plan and start a task', icon: Command },
  { id: 'providers', label: 'Providers & Models', description: 'Manage connected AI models', icon: Server },
  { id: 'my-builds', label: 'My Builds', description: 'Open saved project outputs', icon: Box },
  { id: 'agents', label: 'Agents', description: 'View the agent workforce', icon: Activity }
];

function getSpeechRecognition() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

export default function MaxAssistantDock({ onNavigate }) {
  const [open, setOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [message, setMessage] = useState('Hello. I’m MAX. Ready when you are.');
  const recognitionRef = useRef(null);

  useEffect(() => () => {
    recognitionRef.current?.stop?.();
    if (typeof window !== 'undefined') window.speechSynthesis?.cancel?.();
  }, []);

  const speak = (text) => {
    if (!voiceEnabled || typeof window === 'undefined' || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1;
    utterance.pitch = 1.08;
    utterance.volume = 0.9;
    window.speechSynthesis.speak(utterance);
  };

  const navigate = (tab, label) => {
    onNavigate?.(tab);
    setMessage(`Opening ${label}.`);
    speak(`Opening ${label}.`);
    setOpen(false);
  };

  const handleCommand = (raw) => {
    const command = raw.trim().toLowerCase();
    const target = SHORTCUTS.find((item) => {
      const words = item.id === 'my-builds' ? ['build', 'builds', 'projects', 'outputs']
        : item.id === 'providers' ? ['provider', 'providers', 'models', 'connections']
          : item.id === 'orchestrator' ? ['orchestrator', 'task', 'new task', 'start']
            : ['agent', 'agents', 'workforce', 'topology'];
      return words.some((word) => command.includes(word));
    });
    if (target) {
      navigate(target.id, target.label);
      return;
    }
    const reply = 'I can open Orchestrator, Providers and Models, My Builds, or Agents. Try one of those commands.';
    setMessage(reply);
    speak(reply);
  };

  const startListening = () => {
    const Recognition = getSpeechRecognition();
    if (!Recognition) {
      setMessage('Voice input is not supported by this browser. You can still use the workspace shortcuts.');
      return;
    }
    recognitionRef.current?.stop?.();
    const recognition = new Recognition();
    recognition.lang = navigator.language || 'en-US';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onstart = () => {
      setListening(true);
      setMessage('I’m listening…');
    };
    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      setMessage(`I heard: “${transcript}”`);
      handleCommand(transcript);
    };
    recognition.onerror = () => {
      setListening(false);
      setMessage('I couldn’t hear that clearly. Please try again or use a shortcut.');
    };
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    recognition.start();
  };

  return (
    <>
      {open && (
        <section
          role="dialog"
          aria-modal="false"
          aria-labelledby="key-max-title"
          className="fixed bottom-24 right-3 z-50 flex max-h-[min(760px,calc(100dvh-112px))] w-[min(440px,calc(100vw-24px))] flex-col overflow-hidden rounded-[28px] border border-slate-200 bg-white shadow-[0_24px_80px_rgba(15,23,42,0.22)]"
        >
          <header className="flex shrink-0 items-center justify-between border-b border-slate-100 px-5 py-4">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-slate-900 text-white text-sm font-semibold tracking-wide">M</span>
              <div>
                <h2 id="key-max-title" className="text-sm font-semibold tracking-wide text-slate-900">MAX</h2>
                <p className="text-[11px] text-slate-500">K.E.Y. personal assistant</p>
              </div>
            </div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close MAX" className="rounded-xl p-2 text-slate-500 hover:bg-slate-100">
              <X size={18} />
            </button>
          </header>

          <div className="relative flex min-h-[220px] items-center gap-2 overflow-hidden bg-gradient-to-b from-slate-50 via-white to-blue-50/50 px-3">
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-slate-200 to-transparent" />
            <div className="h-[220px] w-[180px] shrink-0 overflow-hidden">
              <Max3DCharacter size={170} quality="auto" emotion={listening ? 'happy' : 'idle'} state={listening ? 'speaking' : 'idle'} />
            </div>
            <div className="min-w-0 flex-1 py-5 pr-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-blue-700">At your service</p>
              <p className="mt-2 text-base font-semibold leading-snug text-slate-900">Hello. I’m MAX.</p>
              <p className="mt-2 text-xs leading-relaxed text-slate-600">{message}</p>
              <div className="mt-4 flex items-center gap-2">
                <span className={`h-2 w-2 rounded-full ${listening ? 'animate-pulse bg-emerald-500' : 'bg-slate-300'}`} />
                <span className="text-[10px] text-slate-500">{listening ? 'Listening' : 'Ready'}</span>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 border-b border-slate-100 px-4 py-3">
            <button type="button" onClick={listening ? () => recognitionRef.current?.stop?.() : startListening} className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-slate-900 px-3 py-2.5 text-xs font-semibold text-white transition hover:bg-slate-800">
              {listening ? <MicOff size={15} /> : <Mic size={15} />}
              {listening ? 'Stop listening' : 'Talk to MAX'}
            </button>
            <button type="button" onClick={() => setVoiceEnabled((value) => !value)} aria-label={voiceEnabled ? 'Mute MAX voice' : 'Enable MAX voice'} className="rounded-xl border border-slate-200 p-2.5 text-slate-600 hover:bg-slate-50">
              {voiceEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
            </button>
          </div>

          <div className="min-h-0 overflow-y-auto px-4 py-4">
            <p className="mb-2 px-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">Quick actions</p>
            <div className="grid grid-cols-2 gap-2">
              {SHORTCUTS.map(({ id, label, description, icon: Icon }) => (
                <button key={id} type="button" onClick={() => navigate(id, label)} className="flex min-h-[68px] items-start gap-2.5 rounded-2xl border border-slate-200 bg-white p-3 text-left transition hover:border-slate-300 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600">
                  <Icon size={17} className="mt-0.5 shrink-0 text-slate-600" />
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold text-slate-800">{label}</span>
                    <span className="mt-1 block text-[10px] leading-snug text-slate-500">{description}</span>
                  </span>
                </button>
              ))}
            </div>
            <p className="mt-3 px-1 text-[10px] leading-relaxed text-slate-400">Voice controls use your browser’s speech features. Full AI conversation is not connected yet, so MAX won’t pretend to answer questions it cannot process.</p>
          </div>
        </section>
      )}

      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label={open ? 'Close MAX assistant' : 'Open MAX assistant'}
        className="fixed bottom-4 right-3 z-50 flex min-h-[76px] items-center gap-1 rounded-[22px] border border-slate-200 bg-white/95 px-2 py-1 text-left shadow-[0_8px_28px_rgba(15,23,42,0.16)] backdrop-blur transition hover:border-slate-300 hover:shadow-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600"
      >
        <span className="block h-[88px] w-[72px] overflow-hidden">
          <Max3DCharacter size={70} quality="low" emotion="idle" state="idle" />
        </span>
        <span className="pr-2">
          <span className="block text-xs font-semibold tracking-wide text-slate-900">MAX</span>
          <span className="mt-0.5 block text-[10px] text-slate-500">{open ? 'Close' : 'Your AI companion'}</span>
        </span>
        {open && <X size={14} className="mr-1 text-slate-500" />}
      </button>
    </>
  );
}
