const KEYS = {
  PHRASES: 'ms_english_phrases',
  SETTINGS: 'ms_english_settings',
};

export function getSettings() {
  try {
    return JSON.parse(localStorage.getItem(KEYS.SETTINGS) || '{}');
  } catch {
    return {};
  }
}

export function saveSettings(settings) {
  localStorage.setItem(KEYS.SETTINGS, JSON.stringify(settings));
}

export function getApiKey() {
  return getSettings().apiKey || '';
}

export function getPhrases() {
  try {
    return JSON.parse(localStorage.getItem(KEYS.PHRASES) || 'null');
  } catch {
    return null;
  }
}

export function savePhrases(phrases) {
  localStorage.setItem(KEYS.PHRASES, JSON.stringify(phrases));
}
