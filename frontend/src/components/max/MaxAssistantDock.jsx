import React, { useState } from 'react';
import { Bot, Box, Command, Server, Sparkles, X } from 'lucide-react';
import { Max3DCharacter } from './Max3DCharacter.jsx';

const SHORTCUTS = [
  { id: 'orchestrator', label: 'Open Orchestrator', description: 'Start or continue a task', icon: Command },
  { id: 'providers', label: 'Connect providers', description: 'Manage your AI model connections', icon: Server },
  { id: 'my-builds', label: 'View My Builds', description: 'Open saved project outputs', icon: Box }
];

export default function MaxAssistantDock({ onNavigate }) {
  const [open, setOpen] = useState(false);

  const navigate = (tab) => {
    onNavigate?.(tab);
    setOpen(false);
  };

  return (
    <>
      {open && (
        <section
          role="dialog"
          aria-modal="false"
          aria-labelledby="key-max-title"
          className="fixed bottom-24 right-3 z-40 w-[min(360px,calc(100vw-24px))] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        >
          <header className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-slate-900 text-white">
                <Sparkles size={16} />
              </span>
              <div>
                <h2 id="key-max-title" className="text-sm font-semibold text-slate-900">MAX</h2>
                <p className="text-[11px] text-slate-500">Your K.E.Y. workspace guide</p>
              </div>
            </div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close MAX" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100">
              <X size={16} />
            </button>
          </header>

          <div className="flex items-center gap-3 px-4 py-3">
            <div className="h-[112px] w-[86px] shrink-0 overflow-hidden">
              <Max3DCharacter size={84} quality="low" emotion="idle" state="idle" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-900">Hello. I'm MAX.</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">I can help you get around K.E.Y. and open the workspace you need.</p>
            </div>
          </div>

          <div className="space-y-2 px-4 pb-3">
            {SHORTCUTS.map(({ id, label, description, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => navigate(id)}
                className="flex w-full items-center gap-3 rounded-xl border border-slate-200 px-3 py-2.5 text-left transition hover:border-slate-300 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600"
              >
                <Icon size={17} className="shrink-0 text-slate-600" />
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-semibold text-slate-800">{label}</span>
                  <span className="mt-0.5 block text-[11px] text-slate-500">{description}</span>
                </span>
              </button>
            ))}
          </div>

          <p className="border-t border-slate-100 px-4 py-2.5 text-[10px] leading-relaxed text-slate-500">
            MAX's live conversational service is not connected in this build yet. These workspace shortcuts are active.
          </p>
        </section>
      )}

      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label={open ? 'Close MAX assistant' : 'Open MAX assistant'}
        className="fixed bottom-4 right-3 z-40 flex min-h-14 items-center gap-2 rounded-2xl border border-slate-200 bg-white/95 px-2.5 py-1.5 text-left shadow-lg backdrop-blur transition hover:border-slate-300 hover:shadow-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600"
      >
        {!open && (
          <span className="block h-[66px] w-[52px] overflow-hidden">
            <Max3DCharacter size={50} quality="low" emotion="idle" state="idle" />
          </span>
        )}
        <span className="pr-1">
          <span className="block text-xs font-semibold text-slate-900">MAX</span>
          <span className="block text-[10px] text-slate-500">{open ? 'Close assistant' : 'Need a hand?'}</span>
        </span>
        {open && <X size={15} className="text-slate-500" />}
      </button>
    </>
  );
}
