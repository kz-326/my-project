const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const synth = window.speechSynthesis;

let voices = [];

function loadVoices() {
  voices = synth.getVoices();
  if (voices.length === 0) {
    synth.addEventListener('voiceschanged', () => {
      voices = synth.getVoices();
    }, { once: true });
    setTimeout(() => { voices = synth.getVoices(); }, 600);
  }
}

loadVoices();

// Resume synthesis when returning to foreground (iOS bug workaround)
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && synth.paused) synth.resume();
});

export function isSpeechInputAvailable() {
  return !!SR;
}

export function speak(text, { rate = 1.0, pitch = 1.0, voiceName = '' } = {}) {
  if (!synth) return;
  synth.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'en-US';
  utterance.rate = rate;
  utterance.pitch = pitch;

  const preferred = voiceName
    ? voices.find(v => v.name === voiceName)
    : voices.find(v => v.lang.startsWith('en') && !v.name.includes('Google'));
  if (preferred) utterance.voice = preferred;

  synth.speak(utterance);
}

export function stopSpeaking() {
  synth?.cancel();
}

export function getEnglishVoices() {
  return voices.filter(v => v.lang.startsWith('en'));
}

// Returns a cleanup function to stop recognition
export function startListening(onResult, onError) {
  if (!SR) {
    onError(new Error('SpeechRecognition not supported on this browser.'));
    return () => {};
  }

  const rec = new SR();
  rec.lang = 'en-US';
  rec.continuous = false;      // iOS: continuous=true is unreliable
  rec.interimResults = false;  // iOS: interimResults can cause issues

  rec.onresult = (e) => {
    const transcript = e.results[0]?.[0]?.transcript || '';
    onResult(transcript);
  };

  rec.onerror = (e) => {
    if (e.error !== 'aborted') onError(new Error(e.error));
  };

  rec.start(); // must be called synchronously from a user gesture handler

  return () => {
    try { rec.abort(); } catch {}
  };
}
