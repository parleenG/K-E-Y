import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Max3DCharacter } from './Max3DCharacter.jsx';
import { X, Send, Mic, Volume2, Sparkles, Lock, Settings2, ChevronDown } from 'lucide-react';

const starter = { role: 'assistant', content: "Hello. I'm MAX, your K.E.Y. companion. I can explain the workspace, help troubleshoot, and guide you through features. What would you like to work on?" };
function inferEmotion(text = '') {
  const value = text.toLowerCase();
  if (/(thanks|amazing|awesome|great|perfect|wonderful|congratulations|success)/.test(value)) return 'happy';
  if (/(sorry|sad|upset|frustrat|angry|stressed|worried|anxious|confus|overwhelm|problem|error|failed|stuck|help me)/.test(value)) return 'empathetic';
  if (/(why|how|what if|wonder|curious|explain|tell me more)/.test(value)) return 'curious';
  if (/(done|completed|shipped|published|achieved|solved)/.test(value)) return 'celebrating';
  return 'focused';
}
function voiceStyle(emotion) {
  const styles = { happy: [1.08, 1.16], celebrating: [1.12, 1.2], curious: [1.02, 1.12], empathetic: [0.91, 0.96], concerned: [0.92, 0.94], focused: [0.98, 1.02], idle: [1, 1.04] };
  return styles[emotion] || styles.idle;
}

const plans = [
  'Workspace-wide read-only investigations',
  'Daily, weekly and monthly token reports',
  'Efficiency recommendations and usage insights',
  'Provider and model limit monitoring',
  'Proactive alerts and guided navigation'
];

const starterPrompts = [
  'Show me around K.E.Y.',
  'Help me understand providers and models',
  'How do multi-agent builds work?',
  'Help me troubleshoot an issue'
];

function getPresenceLabel(state, busy) {
  if (busy || state === 'thinking') return 'Thinking through it';
  if (state === 'listening') return 'Listening';
  if (state === 'speaking' || state === 'explaining') return 'Speaking';
  if (state === 'concerned') return 'Here to help';
  if (state === 'celebrating') return 'Making progress';
  if (state === 'curious') return 'Curious';
  if (state === 'greeting') return 'Good to see you';
  return 'Ready to help';
}

export default function MaxCompanion() {
  const [open, setOpen] = useState(false);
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
    const next = [...messages, { role: 'user', content }].slice(-12);
    const userMood = inferEmotion(content);
    setHasStartedConversation(true);
    recognitionRef.current?.stop?.();
    recognitionRef.current = null;
    setMessages(next); setDraft(''); setBusy(true); setError('');
    setCharacterState(userMood === 'empathetic' ? 'concerned' : 'thinking');
    setEmotion(userMood === 'empathetic' ? 'empathetic' : userMood);
    try {
      const controller = new AbortController();
      requestRef.current = controller;
      const response = await fetch('/api/v1/max/chat', {
        method: 'POST', credentials: 'include', signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: next.map(({ role, content: text }) => ({ role, content: text })) })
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
        setError(err.message || 'MAX could not respond. Please try again.');
        setCharacterState('concerned'); setEmotion('empathetic');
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
    setName(next); try { localStorage.setItem('key_max_display_name', next); } catch {}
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
      {!open && <button type="button" className="max-launcher" onClick={() => { setOpen(true); setCharacterState('greeting'); setEmotion('happy'); }} aria-label={`Open ${name} companion`} aria-expanded={open}>
        <span className="max-launcher__aura" />
        <Max3DCharacter size={112} emotion={emotion} state={characterState} quality="low" className="max-launcher__character" />
        <span className="max-launcher__label">{name}</span>
        <span className="max-launcher__online" aria-label="MAX companion available" />
      </button>}
      {open && (
        <div className="max-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeCompanion(); }}>
          <section className="max-panel" role="dialog" aria-modal="true" aria-label={`${name} assistant`}>
            <header className="max-panel__header">
              <div className="max-panel__identity">
                <div className="max-panel__avatar"><Max3DCharacter size={86} emotion={emotion} state={characterState} quality="low" /></div>
                <div><div className="max-panel__eyebrow">YOUR K.E.Y. COMPANION</div><h2>{name}</h2><p className={`max-presence max-presence--${characterState}`}><span /> {getPresenceLabel(characterState, busy)}</p></div>
              </div>
              <div className="max-panel__actions">
                <button type="button" onClick={() => setShowSettings((value) => !value)} aria-label="MAX settings"><Settings2 size={17} /></button>
                <button type="button" onClick={closeCompanion} aria-label="Close MAX"><X size={19} /></button>
              </div>
            </header>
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
                <span className="max-pro-card__icon"><Sparkles size={17} /></span><span><strong>MAX Pro</strong><small>Deeper workspace intelligence · $1.99/month</small></span><ChevronDown size={16} />
              </button>
              {showPro && <div className="max-pro-details">
                <div className="max-pro-price">$1.99 <small>/ month · fair-use allowance</small></div>
                {plans.map((item) => <p key={item}><Lock size={13} />{item}</p>)}
                <div className="max-pro-locked">Subscription checkout and entitlement verification are not connected yet. Pro stays locked until billing is verified.</div>
              </div>}
            </div>
            <footer className="max-panel__footer"><span><Volume2 size={13} /> {voiceStatus === 'listening' ? 'Listening' : voiceStatus === 'speaking' ? 'Speaking' : canSpeak && canListen ? 'Voice ready' : 'Voice browser dependent'}</span><span>MAX Free</span></footer>
          </section>
        </div>
      )}
    </>
  );
}
