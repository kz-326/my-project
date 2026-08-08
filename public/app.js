import { BgmPlayer } from './player.js';

const $ = (sel) => document.querySelector(sel);

const els = {
  channels: $('#channels'),
  channelName: $('#channel-name'),
  channelDesc: $('#channel-desc'),
  trackTitle: $('#track-title'),
  trackProgress: $('#track-progress'),
  trackTime: $('#track-time'),
  listeners: $('#listeners'),
  members: $('#members'),
  messages: $('#messages'),
  form: $('#chat-form'),
  input: $('#chat-input'),
  counter: $('#char-counter'),
  nameInput: $('#name-input'),
  playToggle: $('#play-toggle'),
  volume: $('#volume'),
  status: $('#status'),
  toast: $('#toast'),
};

const player = new BgmPlayer();

const state = {
  ws: null,
  clientId: null,
  name: localStorage.getItem('bgm.name') || '',
  channelId: localStorage.getItem('bgm.channel') || null,
  channels: [],
  channel: null,
  limits: { maxMessageLength: 500, maxNameLength: 24 },
  clockOffset: 0,
  reconnectDelay: 1000,
  atBottom: true,
};

// ---------------------------------------------------------------- 接続

function connect() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const params = new URLSearchParams();
  if (state.channelId) params.set('channel', state.channelId);
  if (state.name) params.set('name', state.name);

  setStatus('接続中…', 'pending');
  const ws = new WebSocket(`${proto}//${location.host}/ws?${params}`);
  state.ws = ws;

  ws.addEventListener('open', () => {
    state.reconnectDelay = 1000;
    setStatus('接続済み', 'ok');
    syncClock();
  });

  ws.addEventListener('message', (ev) => {
    let msg;
    try {
      msg = JSON.parse(ev.data);
    } catch {
      return;
    }
    handle(msg);
  });

  ws.addEventListener('close', () => {
    setStatus('切断されました。再接続します…', 'error');
    scheduleReconnect();
  });

  ws.addEventListener('error', () => ws.close());
}

function scheduleReconnect() {
  const delay = state.reconnectDelay;
  state.reconnectDelay = Math.min(delay * 2, 16000);
  setTimeout(connect, delay);
}

function sendJson(payload) {
  if (state.ws?.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify(payload));
  }
}

/** 往復時間から時計のずれを推定する */
function syncClock() {
  sendJson({ type: 'sync', clientTime: Date.now() });
}

function handle(msg) {
  switch (msg.type) {
    case 'welcome':
      state.clientId = msg.clientId;
      state.name = msg.name;
      state.limits = msg.limits;
      state.channels = msg.channels;
      els.nameInput.value = msg.name;
      els.input.maxLength = msg.limits.maxMessageLength;
      localStorage.setItem('bgm.name', msg.name);
      applyClock(msg.serverTime);
      setChannel(msg.channel);
      renderChannels();
      renderHistory(msg.history);
      break;

    case 'switched':
      applyClock(msg.serverTime);
      setChannel(msg.channel);
      renderChannels();
      renderHistory(msg.history);
      break;

    case 'message':
      if (msg.channelId !== state.channel?.id) return;
      appendMessage(msg.message);
      break;

    case 'presence':
      if (msg.channelId !== state.channel?.id) return;
      renderPresence(msg);
      break;

    case 'nowplaying':
      if (msg.channelId !== state.channel?.id) return;
      applyClock(msg.serverTime);
      state.channel.track = msg.track;
      player.setTrack(msg.track);
      renderTrack();
      break;

    case 'renamed':
      state.name = msg.name;
      els.nameInput.value = msg.name;
      localStorage.setItem('bgm.name', msg.name);
      break;

    case 'sync':
      // 片道遅延を往復の半分とみなす
      applyClock(msg.serverTime + (Date.now() - msg.clientTime) / 2);
      break;

    case 'error':
      toast(msg.message);
      break;
  }
}

function applyClock(serverTime) {
  state.clockOffset = serverTime - Date.now();
  player.setClockOffset(state.clockOffset);
}

// ---------------------------------------------------------------- 描画

function setChannel(channel) {
  state.channel = channel;
  state.channelId = channel.id;
  localStorage.setItem('bgm.channel', channel.id);

  document.documentElement.style.setProperty('--accent', channel.accent);
  els.channelName.textContent = channel.name;
  els.channelDesc.textContent = channel.description;

  player.setChannel(channel);
  renderTrack();
}

function renderChannels() {
  els.channels.innerHTML = '';
  for (const c of state.channels) {
    const li = document.createElement('li');
    const button = document.createElement('button');
    button.className = 'channel' + (c.id === state.channel?.id ? ' is-active' : '');
    button.style.setProperty('--dot', c.accent);
    button.setAttribute('aria-current', c.id === state.channel?.id ? 'true' : 'false');

    const name = document.createElement('span');
    name.className = 'channel-name';
    name.textContent = c.name;

    const desc = document.createElement('span');
    desc.className = 'channel-desc';
    desc.textContent = c.description;

    button.append(name, desc);
    button.addEventListener('click', () => {
      if (c.id === state.channel?.id) return;
      sendJson({ type: 'switch', channelId: c.id });
    });

    li.append(button);
    els.channels.append(li);
  }
}

function renderTrack() {
  const track = state.channel?.track;
  if (!track) return;
  els.trackTitle.textContent = track.title;
}

function tickProgress() {
  const track = state.channel?.track;
  if (!track) return;
  const now = Date.now() + state.clockOffset;
  const elapsed = Math.min(track.duration, Math.max(0, now - track.startedAt));
  const ratio = elapsed / track.duration;
  els.trackProgress.style.width = `${(ratio * 100).toFixed(2)}%`;
  els.trackTime.textContent = `${fmtTime(elapsed)} / ${fmtTime(track.duration)}`;
}

function fmtTime(ms) {
  const total = Math.floor(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function renderPresence(msg) {
  els.listeners.textContent = String(msg.listeners);
  els.members.innerHTML = '';
  for (const m of msg.members) {
    const li = document.createElement('li');
    li.textContent = m.name;
    if (m.id === state.clientId) li.classList.add('is-me');
    els.members.append(li);
  }
}

function renderHistory(history) {
  els.messages.innerHTML = '';
  for (const message of history) appendMessage(message, { silent: true });
  scrollToBottom(true);
}

function appendMessage(message, { silent = false } = {}) {
  const wasAtBottom = state.atBottom;
  const el = document.createElement('li');
  el.className = `message message--${message.type}`;

  if (message.type === 'system') {
    el.textContent = message.text;
  } else {
    const head = document.createElement('div');
    head.className = 'message-head';

    const name = document.createElement('span');
    name.className = 'message-name';
    name.textContent = message.name;
    if (message.name === state.name) name.classList.add('is-me');

    const time = document.createElement('time');
    time.className = 'message-time';
    time.dateTime = new Date(message.at).toISOString();
    time.textContent = new Date(message.at).toLocaleTimeString('ja-JP', {
      hour: '2-digit',
      minute: '2-digit',
    });

    const body = document.createElement('p');
    body.className = 'message-body';
    // textContent なので HTML は解釈されない (XSS 対策)
    body.textContent = message.text;

    head.append(name, time);
    el.append(head, body);
  }

  els.messages.append(el);
  if (!silent && wasAtBottom) scrollToBottom();
}

function scrollToBottom(force = false) {
  if (force || state.atBottom) {
    els.messages.scrollTop = els.messages.scrollHeight;
  }
}

let toastTimer = null;
function toast(text) {
  els.toast.textContent = text;
  els.toast.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('is-visible'), 3200);
}

function setStatus(text, kind) {
  els.status.textContent = text;
  els.status.dataset.kind = kind;
}

// ---------------------------------------------------------------- 入力

els.form.addEventListener('submit', (ev) => {
  ev.preventDefault();
  const text = els.input.value;
  if (!text.trim()) return;
  sendJson({ type: 'chat', text });
  els.input.value = '';
  updateCounter();
  scrollToBottom(true);
});

// Enter で送信、Shift+Enter で改行
els.input.addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
    ev.preventDefault();
    els.form.requestSubmit();
  }
});

els.input.addEventListener('input', updateCounter);

function updateCounter() {
  const max = state.limits.maxMessageLength;
  const len = [...els.input.value].length;
  els.counter.textContent = `${len} / ${max}`;
  els.counter.classList.toggle('is-warn', len > max * 0.9);
}

els.nameInput.addEventListener('change', () => {
  const name = els.nameInput.value.trim();
  sendJson({ type: 'rename', name });
});

els.messages.addEventListener('scroll', () => {
  const gap = els.messages.scrollHeight - els.messages.scrollTop - els.messages.clientHeight;
  state.atBottom = gap < 40;
});

els.playToggle.addEventListener('click', async () => {
  if (player.playing) {
    player.pause();
    els.playToggle.textContent = '▶ 再生';
    els.playToggle.setAttribute('aria-pressed', 'false');
  } else {
    await player.play();
    els.playToggle.textContent = '❚❚ 停止';
    els.playToggle.setAttribute('aria-pressed', 'true');
  }
});

els.volume.addEventListener('input', () => {
  const v = Number(els.volume.value) / 100;
  player.setVolume(v);
  localStorage.setItem('bgm.volume', String(v));
});

// ---------------------------------------------------------------- 起動

const savedVolume = Number(localStorage.getItem('bgm.volume'));
if (!Number.isNaN(savedVolume) && savedVolume > 0) {
  player.setVolume(savedVolume);
  els.volume.value = String(Math.round(savedVolume * 100));
}
if (state.name) els.nameInput.value = state.name;

updateCounter();
connect();

setInterval(tickProgress, 250);
setInterval(syncClock, 30_000);

// タブが再表示されたら、再生位置を合わせ直す
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    syncClock();
    if (player.playing) player.restart();
  }
});
