import test from 'node:test';
import assert from 'node:assert/strict';

import { CHANNELS, getChannel, currentTrack, channelInfo } from '../server/channels.js';
import { hashSeed, makeRng } from '../server/random.js';

test('getChannel: 未知の id は null', () => {
  assert.equal(getChannel('存在しない'), null);
  assert.equal(getChannel(undefined), null);
  assert.equal(getChannel('lofi').id, 'lofi');
});

test('チャンネル定義は id が一意', () => {
  const ids = CHANNELS.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('currentTrack: 同じ時刻なら必ず同じトラック', () => {
  const channel = getChannel('lofi');
  const now = 1_700_000_000_000;
  const a = currentTrack(channel, now);
  const b = currentTrack(channel, now);
  assert.deepEqual(a, b);
});

test('currentTrack: 尺の中では同じ、またぐと変わる', () => {
  const channel = getChannel('lofi');
  const start = Math.floor(1_700_000_000_000 / channel.trackDurationMs) * channel.trackDurationMs;

  const head = currentTrack(channel, start);
  const mid = currentTrack(channel, start + channel.trackDurationMs - 1);
  const next = currentTrack(channel, start + channel.trackDurationMs);

  assert.equal(head.index, mid.index);
  assert.equal(head.seed, mid.seed);
  assert.equal(next.index, head.index + 1);
  assert.notEqual(next.seed, head.seed);
});

test('currentTrack: 再生位置が尺の中に収まる', () => {
  for (const channel of CHANNELS) {
    const now = 1_700_000_123_456;
    const track = currentTrack(channel, now);
    const elapsed = now - track.startedAt;
    assert.ok(elapsed >= 0, `${channel.id}: 経過が負`);
    assert.ok(elapsed < track.duration, `${channel.id}: 経過が尺を超えた`);
    assert.equal(track.endsAt - track.startedAt, track.duration);
  }
});

test('channelInfo: 再生に必要な項目が揃う', () => {
  const info = channelInfo(getChannel('ambient'), 1_700_000_000_000);
  assert.equal(info.id, 'ambient');
  assert.ok(info.preset.bpm > 0);
  assert.ok(info.track.title.length > 0);
  assert.equal(typeof info.track.seed, 'number');
});

test('hashSeed / makeRng は決定論的', () => {
  assert.equal(hashSeed('lofi:42'), hashSeed('lofi:42'));
  assert.notEqual(hashSeed('lofi:42'), hashSeed('lofi:43'));

  const a = makeRng(12345);
  const b = makeRng(12345);
  for (let i = 0; i < 20; i++) assert.equal(a(), b());
});

test('makeRng は [0,1) に収まる', () => {
  const rng = makeRng(hashSeed('range'));
  for (let i = 0; i < 5000; i++) {
    const v = rng();
    assert.ok(v >= 0 && v < 1);
  }
});
