import { getPhrases, savePhrases } from './storage.js';
import { speak } from './speech.js';
import { showToast } from './app.js';

export const CATEGORIES = [
  { id: 'all',            label: 'すべて' },
  { id: 'greeting',       label: '挨拶・導入' },
  { id: 'product',        label: '商品説明' },
  { id: 'pricing',        label: '価格・支払い' },
  { id: 'repair',         label: '修理・メンテナンス' },
  { id: 'recommendation', label: 'おすすめ' },
  { id: 'closing',        label: 'クロージング' },
  { id: 'other',          label: 'その他' },
];

const PRESETS = [
  { english: 'Welcome to our store! How can I help you today?', japanese: 'いらっしゃいませ！何かお手伝いできますか？', category: 'greeting' },
  { english: 'Are you looking for something specific?', japanese: '何かお探しですか？', category: 'greeting' },
  { english: 'Please feel free to take your time.', japanese: 'どうぞごゆっくりご覧ください。', category: 'greeting' },
  { english: 'This is one of our most popular models.', japanese: 'こちらは人気モデルの一つです。', category: 'product' },
  { english: 'Would you like to try playing it?', japanese: ' 試奏してみますか？', category: 'product' },
  { english: "It's made of solid spruce top with mahogany back and sides.", japanese: 'トップはスプルース単板、サイド＆バックはマホガニーです。', category: 'product' },
  { english: 'The action is set quite low, so it\'s easy to play.', japanese: '弦高は低めに設定してあるので弾きやすいです。', category: 'product' },
  { english: 'What\'s your budget range?', japanese: 'ご予算はおいくらくらいでしょうか？', category: 'pricing' },
  { english: 'This one is priced at ¥45,000 including tax.', japanese: 'こちらは税込45,000円になります。', category: 'pricing' },
  { english: 'We also have a used one in good condition for less.', japanese: '状態の良い中古品もございます。', category: 'pricing' },
  { english: 'We accept credit cards and cash.', japanese: 'クレジットカードと現金がご利用いただけます。', category: 'pricing' },
  { english: 'For beginners, I\'d recommend starting with this model.', japanese: '初心者の方にはこちらのモデルがおすすめです。', category: 'recommendation' },
  { english: 'This model has a very warm, mellow tone.', japanese: 'こちらは温かみのあるまろやかな音色です。', category: 'recommendation' },
  { english: 'What kind of music do you usually play?', japanese: 'どんなジャンルの音楽を演奏されますか？', category: 'recommendation' },
  { english: 'We can do a basic setup and adjustment for you.', japanese: '基本的なセットアップ・調整を承ります。', category: 'repair' },
  { english: 'The repair will take about one week.', japanese: '修理には約1週間かかります。', category: 'repair' },
  { english: 'We\'ll give you a call when it\'s ready.', japanese: '準備ができましたらお電話します。', category: 'repair' },
  { english: 'Thank you very much for your purchase!', japanese: 'ご購入ありがとうございます！', category: 'closing' },
  { english: 'Please come back anytime!', japanese: 'またぜひいらしてください！', category: 'closing' },
  { english: 'Let me know if you have any other questions.', japanese: '何かご不明な点があればお気軽にどうぞ。', category: 'closing' },
];

let currentCategory = 'all';
let searchQuery = '';
let editingId = null;

function allPhrases() {
  const data = getPhrases();
  if (data === null) {
    // First run — seed presets
    const seeded = PRESETS.map(p => ({ ...p, id: crypto.randomUUID(), createdAt: new Date().toISOString() }));
    savePhrases(seeded);
    return seeded;
  }
  return data;
}

function filtered() {
  return allPhrases().filter(p => {
    const matchCat = currentCategory === 'all' || p.category === currentCategory;
    const q = searchQuery.toLowerCase();
    const matchSearch = !q || p.english.toLowerCase().includes(q) || p.japanese.includes(q);
    return matchCat && matchSearch;
  });
}

function renderList() {
  const list = document.getElementById('phrases-list');
  const items = filtered();
  if (items.length === 0) {
    list.innerHTML = '<p class="phrases-empty">フレーズが見つかりません</p>';
    return;
  }

  const catMap = Object.fromEntries(CATEGORIES.map(c => [c.id, c.label]));

  list.innerHTML = items.map(p => `
    <div class="phrase-card" data-id="${p.id}">
      <div class="en">${escHtml(p.english)}</div>
      <div class="ja">${escHtml(p.japanese)}</div>
      <span class="category-badge">${escHtml(catMap[p.category] || p.category)}</span>
      <div class="phrase-actions">
        <button class="btn-speak" data-id="${p.id}">🔊 読み上げ</button>
        <button class="btn-edit" data-id="${p.id}">✏️</button>
        <button class="btn-delete" data-id="${p.id}">🗑️</button>
      </div>
    </div>
  `).join('');
}

function escHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function openModal(phrase = null) {
  editingId = phrase ? phrase.id : null;
  const modal = document.getElementById('phrase-modal');
  document.getElementById('modal-en').value = phrase?.english || '';
  document.getElementById('modal-ja').value = phrase?.japanese || '';
  document.getElementById('modal-cat').value = phrase?.category || 'greeting';
  document.getElementById('modal-title').textContent = phrase ? 'フレーズを編集' : 'フレーズを追加';
  modal.classList.add('open');
}

function closeModal() {
  document.getElementById('phrase-modal').classList.remove('open');
  editingId = null;
}

function saveFromModal() {
  const en = document.getElementById('modal-en').value.trim();
  const ja = document.getElementById('modal-ja').value.trim();
  const cat = document.getElementById('modal-cat').value;
  if (!en) return;

  const phrases = allPhrases();
  if (editingId) {
    const idx = phrases.findIndex(p => p.id === editingId);
    if (idx >= 0) phrases[idx] = { ...phrases[idx], english: en, japanese: ja, category: cat };
  } else {
    phrases.unshift({ id: crypto.randomUUID(), english: en, japanese: ja, category: cat, createdAt: new Date().toISOString() });
  }
  savePhrases(phrases);
  renderList();
  closeModal();
  showToast(editingId ? '更新しました' : '追加しました');
}

export function initPhrases() {
  // Populate category filter
  const filter = document.getElementById('category-filter');
  filter.innerHTML = CATEGORIES.map(c => `<option value="${c.id}">${c.label}</option>`).join('');

  // Populate modal category select
  const modalCat = document.getElementById('modal-cat');
  modalCat.innerHTML = CATEGORIES.filter(c => c.id !== 'all')
    .map(c => `<option value="${c.id}">${c.label}</option>`).join('');

  filter.addEventListener('change', () => {
    currentCategory = filter.value;
    renderList();
  });

  document.getElementById('phrase-search').addEventListener('input', (e) => {
    searchQuery = e.target.value;
    renderList();
  });

  document.getElementById('add-phrase-btn').addEventListener('click', () => openModal());
  document.getElementById('modal-cancel').addEventListener('click', closeModal);
  document.getElementById('modal-save').addEventListener('click', saveFromModal);

  document.getElementById('phrase-modal').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeModal();
  });

  document.getElementById('phrases-list').addEventListener('click', (e) => {
    const id = e.target.dataset.id;
    if (!id) return;

    if (e.target.classList.contains('btn-speak')) {
      const p = allPhrases().find(p => p.id === id);
      if (p) speak(p.english);
    } else if (e.target.classList.contains('btn-edit')) {
      const p = allPhrases().find(p => p.id === id);
      if (p) openModal(p);
    } else if (e.target.classList.contains('btn-delete')) {
      if (!confirm('このフレーズを削除しますか？')) return;
      const updated = allPhrases().filter(p => p.id !== id);
      savePhrases(updated);
      renderList();
      showToast('削除しました');
    }
  });

  renderList();
}

export function refreshPhrases() {
  renderList();
}
