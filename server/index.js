import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { WebSocketServer } from 'ws';

import { CHANNELS, getChannel, channelInfo, currentTrack } from './channels.js';
import {
  ChatRoom,
  RateLimiter,
  normalizeName,
  normalizeText,
  MAX_MESSAGE_LENGTH,
  MAX_NAME_LENGTH,
} from './chat.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

// ---------------------------------------------------------------- 静的配信

function serveStatic(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const rel = url.pathname === '/' ? '/index.html' : url.pathname;

  // ディレクトリトラバーサル対策: 解決後のパスが PUBLIC_DIR 配下か必ず確認する
  const filePath = path.join(PUBLIC_DIR, path.normalize(rel));
  if (!filePath.startsWith(PUBLIC_DIR + path.sep) && filePath !== PUBLIC_DIR) {
    res.writeHead(403).end('Forbidden');
    return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Not Found');
      return;
    }
    res.writeHead(200, {
      'content-type': MIME[path.extname(filePath)] || 'application/octet-stream',
      'cache-control': 'no-cache',
    });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  if (req.url === '/api/channels') {
    const now = Date.now();
    const body = JSON.stringify({
      now,
      channels: CHANNELS.map((c) => ({
        ...channelInfo(c, now),
        listeners: roomFor(c.id).listenerCount,
      })),
    });
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' }).end(body);
    return;
  }
  serveStatic(req, res);
});

// ---------------------------------------------------------------- 状態

/** channelId -> ChatRoom */
const rooms = new Map();

function roomFor(channelId) {
  let room = rooms.get(channelId);
  if (!room) {
    room = new ChatRoom(channelId);
    rooms.set(channelId, room);
  }
  return room;
}

const wss = new WebSocketServer({ server, path: '/ws' });

/** ws -> { id, name, channelId, limiter, alive } */
const clients = new Map();

function send(ws, type, payload) {
  if (ws.readyState !== ws.OPEN) return;
  ws.send(JSON.stringify({ type, ...payload }));
}

/** 同じチャンネルの全員に配信する */
function broadcast(channelId, type, payload) {
  const frame = JSON.stringify({ type, ...payload });
  for (const [ws, state] of clients) {
    if (state.channelId === channelId && ws.readyState === ws.OPEN) {
      ws.send(frame);
    }
  }
}

function presence(channelId) {
  const room = roomFor(channelId);
  broadcast(channelId, 'presence', {
    channelId,
    listeners: room.listenerCount,
    members: [...room.members.values()].map((m) => ({ id: m.id, name: m.name })),
  });
}

// ---------------------------------------------------------------- 接続

wss.on('connection', (ws, req) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const requested = url.searchParams.get('channel');
  const channel = getChannel(requested) || CHANNELS[0];

  const state = {
    id: randomUUID(),
    name: normalizeName(url.searchParams.get('name')),
    channelId: channel.id,
    limiter: new RateLimiter(),
    alive: true,
  };
  clients.set(ws, state);

  const room = roomFor(channel.id);
  room.join(state.id, state.name);

  // 参加者へ初期状態を送る
  send(ws, 'welcome', {
    clientId: state.id,
    name: state.name,
    serverTime: Date.now(),
    limits: { maxMessageLength: MAX_MESSAGE_LENGTH, maxNameLength: MAX_NAME_LENGTH },
    channel: channelInfo(channel),
    channels: CHANNELS.map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description,
      accent: c.accent,
      listeners: roomFor(c.id).listenerCount,
    })),
    history: room.history,
  });

  broadcast(channel.id, 'message', { channelId: channel.id, message: room.push({ type: 'system', name: null, text: `${state.name} さんが入室しました` }) });
  presence(channel.id);

  ws.on('pong', () => {
    state.alive = true;
  });

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      send(ws, 'error', { message: '不正なデータを受信しました' });
      return;
    }
    handle(ws, state, msg);
  });

  ws.on('close', () => {
    const current = state.channelId;
    const left = roomFor(current).leave(state.id);
    clients.delete(ws);
    if (left) {
      broadcast(current, 'message', { channelId: current, message: roomFor(current).push({ type: 'system', name: null, text: `${left.name} さんが退室しました` }) });
    }
    presence(current);
  });
});

function handle(ws, state, msg) {
  switch (msg?.type) {
    case 'chat': {
      const text = normalizeText(msg.text);
      if (!text) return;

      if (!state.limiter.allow()) {
        send(ws, 'error', {
          message: `送信が速すぎます。${Math.ceil(state.limiter.retryAfter() / 1000)} 秒待ってください`,
        });
        return;
      }

      const room = roomFor(state.channelId);
      const message = room.push({ type: 'chat', name: state.name, text });
      broadcast(state.channelId, 'message', { channelId: state.channelId, message });
      return;
    }

    case 'rename': {
      const name = normalizeName(msg.name);
      if (name === state.name) return;

      const room = roomFor(state.channelId);
      const previous = room.rename(state.id, name);
      state.name = name;
      send(ws, 'renamed', { name });
      if (previous) {
        broadcast(state.channelId, 'message', {
          channelId: state.channelId,
          message: room.push({ type: 'system', name: null, text: `${previous} さんが ${name} に名前を変更しました` }),
        });
      }
      presence(state.channelId);
      return;
    }

    case 'switch': {
      const next = getChannel(msg.channelId);
      if (!next || next.id === state.channelId) return;

      const from = state.channelId;
      const fromRoom = roomFor(from);
      fromRoom.leave(state.id);
      broadcast(from, 'message', {
        channelId: from,
        message: fromRoom.push({ type: 'system', name: null, text: `${state.name} さんが退室しました` }),
      });
      presence(from);

      state.channelId = next.id;
      const toRoom = roomFor(next.id);
      toRoom.join(state.id, state.name);

      send(ws, 'switched', {
        channel: channelInfo(next),
        history: toRoom.history,
        serverTime: Date.now(),
      });
      broadcast(next.id, 'message', {
        channelId: next.id,
        message: toRoom.push({ type: 'system', name: null, text: `${state.name} さんが入室しました` }),
      });
      presence(next.id);
      return;
    }

    case 'sync': {
      // クライアントの時計合わせ用。往復時間から片道遅延を推定してもらう。
      send(ws, 'sync', { clientTime: msg.clientTime, serverTime: Date.now() });
      return;
    }

    default:
      send(ws, 'error', { message: '未知のリクエストです' });
  }
}

// ---------------------------------------------------------------- 定期処理

// 切れた接続の掃除 (30秒ごと)
const heartbeat = setInterval(() => {
  for (const [ws, state] of clients) {
    if (!state.alive) {
      ws.terminate();
      continue;
    }
    state.alive = false;
    ws.ping();
  }
}, 30_000);

// トラックの切り替わりを配信 (1秒ごとに境界をまたいだか確認)
const lastTrackIndex = new Map();
for (const channel of CHANNELS) {
  lastTrackIndex.set(channel.id, currentTrack(channel).index);
}

const ticker = setInterval(() => {
  const now = Date.now();
  for (const channel of CHANNELS) {
    const track = currentTrack(channel, now);
    if (lastTrackIndex.get(channel.id) !== track.index) {
      lastTrackIndex.set(channel.id, track.index);
      broadcast(channel.id, 'nowplaying', { channelId: channel.id, track, serverTime: now });
    }
  }
}, 1000);

function shutdown() {
  clearInterval(heartbeat);
  clearInterval(ticker);
  for (const ws of clients.keys()) ws.close(1001, 'server shutting down');
  wss.close(() => server.close(() => process.exit(0)));
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(PORT, HOST, () => {
  console.log(`BGM channel chat: http://localhost:${PORT}`);
});

export { server, wss };
