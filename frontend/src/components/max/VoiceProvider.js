/**
 * VoiceProvider
 * Abstract TTS: playEmotion(text, emotion)
 * Maps emotions to voice presets.
 */
export const VoiceProvider = {
  playEmotion: (text, emotion) => {
    const utterance = new SpeechSynthesisUtterance(text);

    // Emotion mapping to voice parameters
    switch (emotion) {
      case 'happy':
        utterance.pitch = 1.5;
        utterance.rate = 1.2;
        break;
      case 'serious':
        utterance.pitch = 0.8;
        utterance.rate = 0.9;
        break;
      default:
        utterance.pitch = 1;
        utterance.rate = 1;
    }

    window.speechSynthesis.speak(utterance);
  }
};
