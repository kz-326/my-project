import { randomUUID } from 'node:crypto';

export const MAX_MESSAGE_LENGTH = 500;
export const MAX_NAME_LENGTH = 24;
export const HISTORY_SIZE = 100;

// レート制限: WINDOW_MS の間に MAX_BURST 通まで
const WINDOW_MS = 5000;
const MAX_BURST = 5;

// 制御文字を落とす。タブ・改行・復帰は残し、名前側では空白として畳む。
const CONTROL_CHARS = new RegExp('[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\u007F]', 'g');

const ADJECTIVES = ['ねむい', 'しずかな', 'あまい', 'とおい', 'あおい', 'やさしい', 'ちいさな', 'まるい'];
const NOUNS = ['リスナー', 'ねこ', 'コーヒー', 'まくら', 'ラジオ', 'あめ', 'よる', 'ほし'];

/** 名前の正規化。空なら自動生成する */
export function normalizeName(raw) {
  const trimmed = String(raw ?? '')
    .replace(CONTROL_CHARS, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NAME_LENGTH);

  if (trimmed) return trimmed;

  const a = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)];
  const n = NOUNS[Math.floor(Math.random() * NOUNS.length)];
  return `${a}${n}${Math.floor(Math.random() * 90) + 10}`;
}

/** 本文の正規化。空文字なら null を返す (送信しない) */
export function normalizeText(raw) {
  const text = String(raw ?? '')
    .replace(CONTROL_CHARS, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_MESSAGE_LENGTH);
  return text || null;
}

/**
 * 1チャンネル分のチャット状態。
 * 接続そのものは持たず、履歴と在室者だけを管理する。
 */
export class ChatRoom {
  constructor(channelId) {
    this.channelId = channelId;
    this.history = [];
    this.members = new Map(); // clientId -> { id, name, joinedAt }
  }

  get listenerCount() {
    return this.members.size;
  }

  join(clientId, name) {
    this.members.set(clientId, { id: clientId, name, joinedAt: Date.now() });
  }

  leave(clientId) {
    const member = this.members.get(clientId);
    this.members.delete(clientId);
    return member || null;
  }

  rename(clientId, name) {
    const member = this.members.get(clientId);
    if (!member) return null;
    const previous = member.name;
    member.name = name;
    return previous;
  }

  /** 履歴に積んで、ブロードキャストすべきメッセージを返す */
  push({ type = 'chat', name, text }) {
    const message = {
      id: randomUUID(),
      type,
      name,
      text,
      at: Date.now(),
    };
    this.history.push(message);
    if (this.history.length > HISTORY_SIZE) {
      this.history.splice(0, this.history.length - HISTORY_SIZE);
    }
    return message;
  }
}

/** 接続ごとの送信ペース管理 */
export class RateLimiter {
  constructor(windowMs = WINDOW_MS, maxBurst = MAX_BURST) {
    this.windowMs = windowMs;
    this.maxBurst = maxBurst;
    this.stamps = [];
  }

  /** 送信を許可するなら true */
  allow(now = Date.now()) {
    const cutoff = now - this.windowMs;
    this.stamps = this.stamps.filter((t) => t > cutoff);
    if (this.stamps.length >= this.maxBurst) return false;
    this.stamps.push(now);
    return true;
  }

  /** 次に送信できるまでの残りミリ秒 */
  retryAfter(now = Date.now()) {
    if (this.stamps.length === 0) return 0;
    return Math.max(0, this.stamps[0] + this.windowMs - now);
  }
}
