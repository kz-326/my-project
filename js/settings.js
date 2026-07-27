import { getSettings, saveSettings } from './storage.js';
import { getEnglishVoices } from './speech.js';
import { showToast } from './app.js';

export function initSettings() {
  const settings = getSettings();

  const apiKeyInput = document.getElementById('api-key-input');
  const rateInput = document.getElementById('speech-rate');
  const rateVal = document.getElementById('speech-rate-val');
  const pitchInput = document.getElementById('speech-pitch');
  const pitchVal = document.getElementById('speech-pitch-val');
  const voiceSelect = document.getElementById('voice-select');

  apiKeyInput.value = settings.apiKey || '';
  rateInput.value = settings.speechRate ?? 1.0;
  pitchInput.value = settings.speechPitch ?? 1.0;
  rateVal.textContent = rateInput.value;
  pitchVal.textContent = pitchInput.value;

  rateInput.addEventListener('input', () => { rateVal.textContent = rateInput.value; });
  pitchInput.addEventListener('input', () => { pitchVal.textContent = pitchInput.value; });

  // Load voices (may need a short delay on iOS)
  function populateVoices() {
    const englishVoices = getEnglishVoices();
    voiceSelect.innerHTML = '<option value="">デフォルト</option>' +
      englishVoices.map(v => `<option value="${v.name}"${settings.selectedVoice === v.name ? ' selected' : ''}>${v.name} (${v.lang})</option>`).join('');
  }

  populateVoices();
  setTimeout(populateVoices, 800); // retry for iOS

  document.getElementById('btn-save-settings').addEventListener('click', () => {
    saveSettings({
      apiKey: apiKeyInput.value.trim(),
      speechRate: parseFloat(rateInput.value),
      speechPitch: parseFloat(pitchInput.value),
      selectedVoice: voiceSelect.value,
    });
    showToast('設定を保存しました');
  });

  document.getElementById('btn-toggle-key').addEventListener('click', () => {
    apiKeyInput.type = apiKeyInput.type === 'password' ? 'text' : 'password';
  });
}
