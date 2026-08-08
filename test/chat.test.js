import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ChatRoom,
  RateLimiter,
  normalizeName,
  normalizeText,
  HISTORY_SIZE,
  MAX_MESSAGE_LENGTH,
  MAX_NAME_LENGTH,
} from '../server/chat.js';

test('normalizeName: 空なら自動生成する', () => {
  assert.notEqual(normalizeName(''), '');
  assert.notEqual(normalizeName('   '), '');
  assert.notEqual(normalizeName(null), '');
});

test('normalizeName: 長さを切り詰める', () => {
  const name = normalizeName('あ'.repeat(100));
  assert.equal([...name].length, MAX_NAME_LENGTH);
});

test('normalizeName: 制御文字と連続空白を潰す', () => {
  const NUL = String.fromCharCode(0);
  assert.equal(normalizeName(`a${NUL}b`), 'ab');
  assert.equal(normalizeName('a\nb'), 'a b');
  assert.equal(normalizeName('  a   b  '), 'a b');
});

test('normalizeText: 空白のみは null', () => {
  assert.equal(normalizeText('   '), null);
  assert.equal(normalizeText(''), null);
  assert.equal(normalizeText(undefined), null);
});

test('normalizeText: 改行は残し、制御文字は消す', () => {
  assert.equal(normalizeText('一行目\n二行目'), '一行目\n二行目');
  const BEL = String.fromCharCode(7);
  assert.equal(normalizeText(`a${BEL}b`), 'ab');
});

test('normalizeText: 3行以上の空行を畳む', () => {
  assert.equal(normalizeText('a\n\n\n\n\nb'), 'a\n\nb');
});

test('normalizeText: 上限で切り詰める', () => {
  const text = normalizeText('x'.repeat(MAX_MESSAGE_LENGTH + 50));
  assert.equal(text.length, MAX_MESSAGE_LENGTH);
});

test('ChatRoom: 入退室でリスナー数が変わる', () => {
  const room = new ChatRoom('lofi');
  assert.equal(room.listenerCount, 0);

  room.join('a', 'あかり');
  room.join('b', 'ひかる');
  assert.equal(room.listenerCount, 2);

  const left = room.leave('a');
  assert.equal(left.name, 'あかり');
  assert.equal(room.listenerCount, 1);

  assert.equal(room.leave('存在しない'), null);
});

test('ChatRoom: 改名は前の名前を返す', () => {
  const room = new ChatRoom('lofi');
  room.join('a', 'あかり');
  assert.equal(room.rename('a', 'ひかる'), 'あかり');
  assert.equal(room.members.get('a').name, 'ひかる');
  assert.equal(room.rename('未参加', 'x'), null);
});

test('ChatRoom: 履歴は上限を超えない', () => {
  const room = new ChatRoom('lofi');
  for (let i = 0; i < HISTORY_SIZE + 30; i++) {
    room.push({ name: 'a', text: `msg ${i}` });
  }
  assert.equal(room.history.length, HISTORY_SIZE);
  // 新しいものが残る
  assert.equal(room.history.at(-1).text, `msg ${HISTORY_SIZE + 29}`);
});

test('ChatRoom: メッセージに id と時刻が付く', () => {
  const room = new ChatRoom('lofi');
  const message = room.push({ name: 'a', text: 'やあ' });
  assert.ok(message.id);
  assert.equal(message.type, 'chat');
  assert.ok(message.at <= Date.now());
});

test('RateLimiter: 上限まで許可し、その後は拒否する', () => {
  const limiter = new RateLimiter(1000, 3);
  const t = 10_000;

  assert.equal(limiter.allow(t), true);
  assert.equal(limiter.allow(t), true);
  assert.equal(limiter.allow(t), true);
  assert.equal(limiter.allow(t), false);

  // ウィンドウを抜ければ再び許可
  assert.equal(limiter.allow(t + 1001), true);
});

test('RateLimiter: retryAfter は待ち時間を返す', () => {
  const limiter = new RateLimiter(1000, 1);
  const t = 10_000;
  limiter.allow(t);
  assert.equal(limiter.retryAfter(t), 1000);
  assert.equal(limiter.retryAfter(t + 400), 600);
  assert.equal(limiter.retryAfter(t + 5000), 0);
});
