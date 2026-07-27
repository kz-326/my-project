import { sendMessage } from './api.js';
import { speak, stopSpeaking, isSpeechInputAvailable, startListening } from './speech.js';
import { getSettings } from './storage.js';
import { showToast } from './app.js';

const SCENARIOS = {
  guitar: {
    label: 'ギター接客',
    prompt: `You are a foreign customer visiting a Japanese music instrument store, looking at guitars.
The user is a Japanese store staff member practicing English customer service.
Ask natural questions about guitars (specs, price, playability, recommendations for your level).
Keep each response to 2-3 sentences. After your response, add a brief Japanese hint in square brackets like [ヒント: 〇〇と言ってみよう] suggesting what the staff could say next.
Be encouraging if the staff makes grammar mistakes — just continue naturally.`,
  },
  strings: {
    label: '弦楽器接客（バイオリン・チェロ）',
    prompt: `You are a foreign customer interested in string instruments (violin or cello) at a Japanese music store.
The user is Japanese staff practicing English. Ask about beginner vs intermediate instruments, price, bow, rosin, etc.
Keep responses to 2-3 sentences. Add a Japanese hint in [brackets] after each reply.`,
  },
  wind: {
    label: '管楽器接客',
    prompt: `You are a foreign customer looking at wind instruments (flute, clarinet, or saxophone) in a Japanese music store.
The user is Japanese staff practicing English. Ask about brands, difficulty, maintenance, accessories.
Keep responses to 2-3 sentences. Add a Japanese hint in [brackets] after each reply.`,
  },
  piano: {
    label: 'ピアノ・キーボード接客',
    prompt: `You are a foreign customer interested in pianos or keyboards at a Japanese music store.
The user is Japanese staff practicing English. Ask about acoustic vs digital, size, touch sensitivity, price range.
Keep responses to 2-3 sentences. Add a Japanese hint in [brackets] after each reply.`,
  },
  repair: {
    label: '修理・メンテナンス相談',
    prompt: `You are a foreign customer who needs instrument repair or maintenance at a Japanese music store.
The user is Japanese staff practicing English. Explain your issue (broken string, tuning peg, scratch, etc.).
Keep responses to 2-3 sentences. Add a Japanese hint in [brackets] after each reply.`,
  },
};

let messages = [];
let currentScenario = 'guitar';
let stopListening = null;
let isLoading = false;

export function initConversation() {
  const scenarioSelect = document.getElementById('scenario-select');
  scenarioSelect.innerHTML = Object.entries(SCENARIOS)
    .map(([id, s]) => `<option value="${id}">${s.label}</option>`).join('');

  scenarioSelect.addEventListener('change', () => {
    currentScenario = scenarioSelect.value;
    resetConversation();
  });

  document.getElementById('btn-reset').addEventListener('click', resetConversation);

  const micBtn = document.getElementById('btn-mic');
  if (!isSpeechInputAvailable()) {
    micBtn.classList.add('unavailable');
    micBtn.title = 'このブラウザは音声入力に対応していません';
  }

  // IMPORTANT: startListening must be called synchronously from click handler on iOS
  micBtn.addEventListener('click', () => {
    if (micBtn.classList.contains('unavailable') || isLoading) return;

    if (stopListening) {
      stopListening();
      stopListening = null;
      micBtn.classList.remove('listening');
      return;
    }

    micBtn.classList.add('listening');
    stopListening = startListening(
      (transcript) => {
        stopListening = null;
        micBtn.classList.remove('listening');
        if (transcript) submitMessage(transcript);
      },
      (err) => {
        stopListening = null;
        micBtn.classList.remove('listening');
        showToast('音声認識エラー: ' + err.message);
      }
    );
  });

  document.getElementById('btn-send').addEventListener('click', () => {
    const input = document.getElementById('text-input');
    const text = input.value.trim();
    if (!text || isLoading) return;
    input.value = '';
    submitMessage(text);
  });

  document.getElementById('text-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      document.getElementById('btn-send').click();
    }
  });

  renderEmpty();
}

function resetConversation() {
  messages = [];
  stopSpeaking();
  if (stopListening) {
    stopListening();
    stopListening = null;
    document.getElementById('btn-mic').classList.remove('listening');
  }
  renderEmpty();
}

function renderEmpty() {
  document.getElementById('chat-messages').innerHTML = `
    <div class="chat-empty">
      <div class="icon">🎸</div>
      <p>マイクボタンを押して英語で話しかけてみよう！<br>AIが外国人客として返答します。</p>
    </div>
  `;
}

async function submitMessage(text) {
  if (isLoading) return;
  isLoading = true;

  const chatEl = document.getElementById('chat-messages');

  // Remove empty state
  const emptyEl = chatEl.querySelector('.chat-empty');
  if (emptyEl) emptyEl.remove();

  // User bubble
  appendBubble(chatEl, 'user', text);
  messages.push({ role: 'user', content: text });

  // AI bubble (streaming)
  const aiBubble = appendBubble(chatEl, 'ai', '');
  aiBubble.classList.add('streaming');
  aiBubble.innerHTML = '<div class="loading-dots"><span></span><span></span><span></span></div>';

  const settings = getSettings();
  let fullText = '';

  try {
    fullText = await sendMessage(messages, SCENARIOS[currentScenario].prompt, (chunk) => {
      if (aiBubble.querySelector('.loading-dots')) {
        aiBubble.innerHTML = '';
      }
      fullText += chunk;
      renderAIBubble(aiBubble, fullText);
      scrollToBottom(chatEl);
    });

    aiBubble.classList.remove('streaming');
    messages.push({ role: 'assistant', content: fullText });

    // Read aloud (English part only, strip the hint)
    const englishPart = fullText.replace(/\[ヒント:.*?\]/gs, '').trim();
    if (englishPart) {
      speak(englishPart, {
        rate: settings.speechRate ?? 1.0,
        pitch: settings.speechPitch ?? 1.0,
        voiceName: settings.selectedVoice || '',
      });
    }
  } catch (err) {
    aiBubble.classList.remove('streaming');
    aiBubble.innerHTML = `<span style="color:var(--accent)">エラー: ${err.message}</span>`;
    if (err.message.includes('API key')) {
      setTimeout(() => {
        document.querySelector('[data-tab="settings"]')?.click();
      }, 1500);
    }
  } finally {
    isLoading = false;
    document.getElementById('btn-send').disabled = false;
    scrollToBottom(chatEl);
  }
}

function appendBubble(container, role, text) {
  const el = document.createElement('div');
  el.className = `bubble ${role}`;
  if (text) renderAIBubble(el, text);
  container.appendChild(el);
  scrollToBottom(container);
  return el;
}

function renderAIBubble(el, text) {
  // Separate hint from main text
  const hintMatch = text.match(/\[ヒント:(.*?)\]/s);
  const mainText = text.replace(/\[ヒント:.*?\]/gs, '').trim();
  el.innerHTML = escHtml(mainText).replace(/\n/g, '<br>');
  if (hintMatch) {
    el.innerHTML += `<span class="hint">💡 ${escHtml(hintMatch[1].trim())}</span>`;
  }
}

function escHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function scrollToBottom(el) {
  el.scrollTop = el.scrollHeight;
}
