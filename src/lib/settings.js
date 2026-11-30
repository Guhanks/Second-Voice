import { isLang } from './languages.js';

const KEY = 'second-voice.settings';

function defaultLang() {
  const nav = (typeof navigator !== 'undefined' ? navigator.language : '').toLowerCase().split('-')[0];
  return isLang(nav) ? nav : 'ta';
}

export function loadSettings() {
  // voiceMode: 'auto' = phone voice if installed, else natural online voice; 'cloud' = always online voice
  const base = { lang: defaultLang(), elderName: '', contactName: '', chatId: '', phone: '', voiceMode: 'auto' };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    const merged = { ...base, ...saved };
    if (!isLang(merged.lang)) merged.lang = base.lang;
    if (!['auto', 'cloud'].includes(merged.voiceMode)) merged.voiceMode = 'auto';
    return merged;
  } catch {
    return base;
  }
}

export function saveSettings(s) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
    return true;
  } catch {
    return false;
  }
}
