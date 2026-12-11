export function createDictationSession({ language = 'en-IN', onTranscript = () => {}, onError = () => {}, onEnd = () => {} } = {}) {
  const Recognition = typeof window !== 'undefined'
    ? (window.SpeechRecognition || window.webkitSpeechRecognition)
    : null;
  if (!Recognition) return null;
  const recognition = new Recognition();
  recognition.lang = language;
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;
  recognition.onresult = (event) => {
    let finalText = '';
    let interimText = '';
    for (let index = event.resultIndex; index < event.results.length; index += 1) {
      const result = event.results[index];
      const text = result?.[0]?.transcript || '';
      if (result.isFinal) finalText += text;
      else interimText += text;
    }
    onTranscript({ finalText: finalText.trim(), interimText: interimText.trim() });
  };
  recognition.onerror = (event) => onError(event?.error || 'speech-recognition-error');
  recognition.onend = onEnd;
  return recognition;
}

export function speakText(text, { language = 'en-IN', rate = 1, onEnd = () => {} } = {}) {
  if (typeof window === 'undefined' || !window.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined') return false;
  const content = String(text || '').trim().slice(0, 12000);
  if (!content) return false;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(content);
  utterance.lang = language;
  utterance.rate = Math.max(0.7, Math.min(1.2, Number(rate) || 1));
  utterance.onend = onEnd;
  window.speechSynthesis.speak(utterance);
  return true;
}

export function stopSpeaking() {
  if (typeof window !== 'undefined' && window.speechSynthesis) window.speechSynthesis.cancel();
}

export function supportsDictation() {
  return typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

export function supportsSpeechOutput() {
  return typeof window !== 'undefined' && Boolean(window.speechSynthesis);
}
