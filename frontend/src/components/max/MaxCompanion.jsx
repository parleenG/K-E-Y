import React, { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';

const Max3DCharacter = lazy(() => import('./Max3DCharacter.jsx').then((module) => ({ default: module.Max3DCharacter })));

function MaxCharacterFallback() {
  return <span className="max-character-fallback" aria-hidden="true">M</span>;
}
import { getPresenceLabel, inferEmotion, isBuildObjective, proFeatureDescriptions as plans, resolveNavigationIntent, starterPrompts, voiceStyle } from './max-companion-utils.js';
import { X, Send, Mic, Volume2, Sparkles, Lock, Settings2, ChevronDown } from 'lucide-react';

const starter = { role: 'assistant', content: "Hello. I'm MAX, your K.E.Y. companion. I can explain the workspace, help troubleshoot, and guide you through features. What would you like to work on?" };

export default function MaxCompanion({ onNavigate, onSubmitObjective, canOrchestrate = false }) {
  const [open, setOpen] = useState(false);
  const [characterRequested, setCharacterRequested] = useState(false);
  const [messages, setMessages] = useState([starter]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [emotion, setEmotion] = useState('idle');
  const [characterState, setCharacterState] = useState('idle');
  const [name, setName] = useState(() => { try { return localStorage.getItem('key_max_display_name') || 'MAX'; } catch { return 'MAX'; } });
  const [showSettings, setShowSettings] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [showPro, setShowPro] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState('off');
  const [hasStartedConversation, setHasStartedConversation] = useState(false);
  const endRef = useRef(null);
  const recognitionRef = useRef(null);
  const requestRef = useRef(null);
  const wanderRef = useRef(null);
  const stateTimerRef = useRef(null);
  const busyRef = useRef(false);
  const characterStateRef = useRef('idle');
  busyRef.current = busy;
  characterStateRef.current = characterState;
  const closeCompanion = useCallback(() => {
    recognitionRef.current?.stop?.();
    window.speechSynthesis?.cancel?.();
    requestRef.current?.abort?.();
    window.clearTimeout(stateTimerRef.current);
    setOpen(false);
  }, []);
  const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const canListen = typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }); }, [messages, busy]);
  useEffect(() => {
    if (!open) { setCharacterState('idle'); setEmotion('idle'); return undefined; }
    setCharacterState('greeting'); setEmotion('happy');
    const greetingTimer = window.setTimeout(() => setCharacterState('idle'), 1700);
    const wanderTimer = window.setInterval(() => {
      if (!busyRef.current && !['listening', 'speaking', 'thinking', 'greeting'].includes(characterStateRef.current)) {
        setCharacterState('wandering');
        window.clearTimeout(wanderRef.current);
        wanderRef.current = window.setTimeout(() => setCharacterState((current) => current === 'wandering' ? 'idle' : current), 1800);
      }
    }, 8500);
    return () => {
      window.clearTimeout(greetingTimer);
      window.clearInterval(wanderTimer);
      window.clearTimeout(wanderRef.current);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') closeCompanion();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, closeCompanion]);

  useEffect(() => () => {
    recognitionRef.current?.stop?.();
    window.speechSynthesis?.cancel?.();
    requestRef.current?.abort?.();
    window.clearTimeout(wanderRef.current);
    window.clearTimeout(stateTimerRef.current);
  }, []);

  const speak = (text, emotionOverride) => {
    if (!canSpeak || !voiceEnabled || typeof SpeechSynthesisUtterance === 'undefined') return;
    try {
      window.speechSynthesis.cancel();
      const mood = emotionOverride || inferEmotion(text);
      const style = voiceStyle(mood);
      const utterance = new SpeechSynthesisUtterance(text);
      const voices = window.speechSynthesis.getVoices();
      const preferredVoice = voices.find((voice) => /en[-_](US|GB|AU)/i.test(voice.lang) && !/compact/i.test(voice.name));
      if (preferredVoice) utterance.voice = preferredVoice;
      utterance.rate = style[0]; utterance.pitch = style[1]; utterance.volume = 1;
      setEmotion(mood);
      setCharacterState(mood === 'celebrating' ? 'celebrating' : mood === 'empathetic' ? 'concerned' : 'speaking');
      utterance.onstart = () => { setVoiceStatus('speaking'); setCharacterState('speaking'); };
      utterance.onend = () => {
        setVoiceStatus('off');
        setCharacterState('idle');
        setEmotion('idle');
      };
      utterance.onerror = () => {
        setVoiceStatus('off');
        setCharacterState('idle');
        setEmotion('idle');
      };
      window.speechSynthesis.speak(utterance);
    } catch {
      setError('Voice playback is unavailable in this browser.');
    }
  };

  const listen = () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) { setError('Voice input is not supported by this browser.'); return; }
    let recognition;
    try {
      recognition = new SpeechRecognition();
      recognitionRef.current = recognition;
    } catch {
      setError('Voice input could not be initialized in this browser.');
      return;
    }
    recognition.lang = navigator.language || 'en-US';
    recognition.interimResults = false;
    recognition.onstart = () => { setVoiceStatus('listening'); setCharacterState('listening'); setEmotion('curious'); };
    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      setDraft((value) => [value, transcript].filter(Boolean).join(' ').slice(0, 4000));
      const mood = inferEmotion(transcript);
      setEmotion(mood); setCharacterState(mood === 'empathetic' ? 'concerned' : 'listening');
    };
    recognition.onerror = () => {
      setVoiceStatus('off');
      setError('Voice input could not start. Check microphone permission.');
    };
    recognition.onend = () => {
      recognitionRef.current = null;
      setVoiceStatus('off');
      if (characterStateRef.current === 'listening') {
        setCharacterState('idle');
        setEmotion('idle');
      }
    };
    try { recognition.start(); }
    catch {
      recognitionRef.current = null;
      setError('Microphone access is unavailable. Check browser permission and try again.');
    }
  };

  const send = async (event) => {
    event?.preventDefault();
    const content = draft.trim();
    if (!content || busy) return;

    const nextMessages = [...messages, { role: 'user', content }].slice(-12);
    const userMood = inferEmotion(content);
    setHasStartedConversation(true);
    recognitionRef.current?.stop?.();
    recognitionRef.current = null;
    setDraft('');
    setError('');

    const navigation = resolveNavigationIntent(content);
    if (navigation) {
      setMessages([...nextMessages, { role: 'assistant', content: 'Opening ' + navigation.label + ' in K.E.Y.' }].slice(-13));
      setEmotion('curious');
      setCharacterState('explaining');
      onNavigate?.(navigation.id);
      window.clearTimeout(stateTimerRef.current);
      stateTimerRef.current = window.setTimeout(() => setCharacterState('idle'), 1400);
      return;
    }

    if (isBuildObjective(content)) {
      setMessages(nextMessages);
      setBusy(true);
      setCharacterState('thinking');
      setEmotion('focused');
      if (!canOrchestrate || typeof onSubmitObjective !== 'function') {
        setMessages((current) => [...current, {
          role: 'assistant',
          content: 'I can hand build requests to the K.E.Y. Orchestrator, but the authenticated workspace is not ready. Please check your connection and try again.'
        }].slice(-13));
        setBusy(false);
        setCharacterState('idle');
        return;
      }

      onNavigate?.('orchestrator');
      try {
        const submitted = await onSubmitObjective({ objective: content, attachments: [], buildId: null });
        if (submitted !== true) throw new Error('The Orchestrator could not confirm that the request completed. Check its run status before retrying.');
        setMessages((current) => [...current, {
          role: 'assistant',
          content: 'The K.E.Y. Orchestrator has completed the request. Open Orchestrator to review the run, result and any saved build.'
        }].slice(-13));
        setEmotion('celebrating');
        setCharacterState('celebrating');
      } catch (err) {
        const message = err?.message || 'I could not hand that request to the K.E.Y. Orchestrator.';
        setError(message);
        setMessages((current) => [...current, { role: 'assistant', content: message }].slice(-13));
        setEmotion('empathetic');
        setCharacterState('concerned');
      } finally {
        setBusy(false);
        window.clearTimeout(stateTimerRef.current);
        stateTimerRef.current = window.setTimeout(() => {
          setCharacterState((current) => ['celebrating', 'concerned'].includes(current) ? 'idle' : current);
        }, 1800);
      }
      return;
    }

    setMessages(nextMessages);
    setBusy(true);
    setCharacterState(userMood === 'empathetic' ? 'concerned' : 'thinking');
    setEmotion(userMood === 'empathetic' ? 'empathetic' : userMood);
    try {
      const controller = new AbortController();
      requestRef.current = controller;
      const response = await fetch('/api/v1/max/chat', {
        method: 'POST', credentials: 'include', signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: nextMessages.map(({ role, content: text }) => ({ role, content: text })) })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.error?.message || 'MAX is temporarily unavailable.');
      const reply = String(payload.reply || '').trim();
      if (!reply) throw new Error('MAX returned an empty response.');
      setMessages((current) => [...current, { role: 'assistant', content: reply }].slice(-13));
      const replyMood = userMood === 'empathetic' ? 'empathetic' : inferEmotion(reply);
      setEmotion(replyMood);
      setCharacterState(replyMood === 'celebrating' ? 'celebrating' : replyMood === 'empathetic' ? 'concerned' : 'speaking');
      speak(reply, replyMood);
    } catch (err) {
      if (err.name !== 'AbortError') {
        const message = err.message || 'MAX could not respond. Please try again.';
        setError(message);
        setMessages((current) => [...current, { role: 'assistant', content: message }].slice(-13));
        setCharacterState('concerned');
        setEmotion('empathetic');
      }
    } finally {
      requestRef.current = null;
      setBusy(false);
      if (!voiceEnabled) {
        window.clearTimeout(stateTimerRef.current);
        stateTimerRef.current = window.setTimeout(() => setCharacterState((current) => ['speaking', 'celebrating', 'concerned'].includes(current) ? 'idle' : current), 1600);
      }
    }
  };

  const updateName = (value) => {
    const next = value.trim().slice(0, 24) || 'MAX';
    setName(next);
    try {
      localStorage.setItem('key_max_display_name', next);
    } catch {
      // The in-memory name remains available when browser storage is disabled.
      setName(next);
    }
  };

  const toggleVoice = (enabled) => {
    setVoiceEnabled(enabled);
    if (!enabled) {
      window.speechSynthesis?.cancel?.();
      recognitionRef.current?.stop?.();
      recognitionRef.current = null;
      setVoiceStatus('off');
      if (characterStateRef.current === 'speaking' || characterStateRef.current === 'listening') {
        setCharacterState('idle');
        setEmotion('idle');
      }
    }
  };

  const choosePrompt = (prompt) => {
    setDraft(prompt);
    setError('');
  };

  return (
    <>
      {!open && <button type="button" className="max-launcher" onClick={() => { setCharacterRequested(true); setOpen(true); setCharacterState('greeting'); setEmotion('happy'); }} aria-label={`Open ${name} companion`} aria-expanded={open}>
        <span className="max-launcher__aura" />
        {characterRequested ? <Suspense fallback={<MaxCharacterFallback />}><Max3DCharacter size={112} emotion={emotion} state={characterState} quality="low" className="max-launcher__character" /></Suspense> : <MaxCharacterFallback />}
        <span className="max-launcher__label">{name}</span>
        <span className="max-launcher__online" aria-label="MAX companion available" />
      </button>}
      {open && (
        <div className="max-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeCompanion(); }}>
          <section className="max-panel" role="dialog" aria-modal="true" aria-label={`${name} assistant`}>
            <header className="max-panel__header">
              <div className="max-panel__identity">
                
                <div><div className="max-panel__eyebrow">YOUR K.E.Y. COMPANION</div><h2>{name}</h2><p className={`max-presence max-presence--${characterState}`}><span /> {getPresenceLabel(characterState, busy)}</p></div>
              </div>
              <div className="max-panel__actions">
                <button type="button" onClick={() => setShowSettings((value) => !value)} aria-label="MAX settings"><Settings2 size={17} /></button>
                <button type="button" onClick={closeCompanion} aria-label="Close MAX"><X size={19} /></button>
              </div>
            </header>
            <section className="max-panel__hero" aria-label="MAX character">
              <div className="max-panel__hero-visual">
                <span className="max-panel__hero-orbit max-panel__hero-orbit--one" />
                <span className="max-panel__hero-orbit max-panel__hero-orbit--two" />
                <Suspense fallback={<MaxCharacterFallback />}><Max3DCharacter size={150} emotion={emotion} state={characterState} quality="auto" className="max-panel__hero-character" /></Suspense>
              </div>
              <div className="max-panel__hero-copy">
                <span className="max-panel__hero-kicker">YOUR K.E.Y. COMPANION</span>
                <strong>{busy ? 'Working through it.' : characterState === 'listening' ? 'I’m listening.' : characterState === 'speaking' ? 'Here’s what I found.' : 'At your service.'}</strong>
                <p>Ask me anything about K.E.Y., or ask me to open a workspace area.</p>
                <small><span />{getPresenceLabel(characterState, busy)}</small>
              </div>
            </section>
            {showSettings && <div className="max-settings">
              <label>Companion name<input value={name} maxLength={24} onChange={(event) => updateName(event.target.value)} /></label>
              <label className="max-toggle"><input type="checkbox" checked={voiceEnabled} onChange={(event) => toggleVoice(event.target.checked)} disabled={!canSpeak} /> Read replies aloud {canSpeak ? '' : '(not supported)'}</label>
            </div>}
            <div className="max-panel__body">
              <div className="max-chat" aria-live="polite" aria-relevant="additions text">
                {messages.map((message, index) => <div key={index} className={`max-message max-message--${message.role}`}><span>{message.role === 'assistant' ? name : 'You'}</span><p>{message.content}</p></div>)}
                {messages.length === 1 && !hasStartedConversation && <div className="max-suggestions" aria-label="Suggested questions">
                  <span>QUICK START</span>
                  <div>{starterPrompts.map((prompt) => <button type="button" key={prompt} onClick={() => choosePrompt(prompt)}>{prompt}</button>)}</div>
                </div>}
                {busy && <div className="max-thinking" role="status"><span /><span /><span /> MAX is thinking</div>}
                <div ref={endRef} />
              </div>
              {error && <div className="max-error" role="alert">{error}</div>}
              <form className="max-composer" onSubmit={send}>
                <textarea value={draft} onChange={(event) => setDraft(event.target.value.slice(0, 4000))} placeholder={`Message ${name}…`} rows={2} maxLength={4000} />
                <div className="max-composer__tools">
                  <span>{draft.length}/4000</span>
                  <button type="button" onClick={listen} disabled={!canListen || busy} aria-label="Use voice input" title={canListen ? 'Voice input' : 'Voice input not supported'}><Mic size={17} /></button>
                  <button type="submit" disabled={busy || !draft.trim()} aria-label="Send message"><Send size={16} /></button>
                </div>
              </form>
              <div className="max-privacy-note">MAX is separate from Orchestrator. It cannot execute builds or change workspace settings.</div>
              <button type="button" className="max-pro-card" onClick={() => setShowPro((value) => !value)} aria-expanded={showPro}>
                <span className="max-pro-card__icon"><Sparkles size={17} /></span><span><strong>MAX Pro</strong><small>Workspace intelligence · planned add-on</small></span><ChevronDown size={16} />
              </button>
              {showPro && <div className="max-pro-details">
                <div className="max-pro-price">Coming soon <small>· optional workspace add-on</small></div>
                {plans.map((item) => <p key={item}><Lock size={13} />{item}</p>)}
                <div className="max-pro-locked">MAX Pro remains locked until subscription verification, workspace entitlements and checkout are connected.</div>
              </div>}
            </div>
            <footer className="max-panel__footer"><span><Volume2 size={13} /> {voiceStatus === 'listening' ? 'Listening' : voiceStatus === 'speaking' ? 'Speaking' : canSpeak && canListen ? 'Voice ready' : 'Voice browser dependent'}</span><span>MAX Free</span></footer>
          </section>
        </div>
      )}
    </>
  );
}
