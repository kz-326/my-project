import { initConversation } from './conversation.js';
import { initPhrases } from './phrases.js';
import { initSettings } from './settings.js';

// Toast utility (exported for use in other modules)
let toastTimer;
export function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2000);
}

// Tab navigation
function initTabs() {
  const panels = document.querySelectorAll('.tab-panel');
  const navBtns = document.querySelectorAll('.nav-btn');

  navBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab;
      panels.forEach(p => p.classList.toggle('active', p.id === `tab-${tab}`));
      navBtns.forEach(b => b.classList.toggle('active', b === btn));
    });
  });
}

// Service Worker registration
function registerSW() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
}

initTabs();
initConversation();
initPhrases();
initSettings();
registerSW();
