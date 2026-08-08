import { hashSeed, makeRng, pick } from './random.js';

/**
 * チャンネル定義。
 *
 * BGM は音源ファイルを同梱せず、クライアントの Web Audio API で
 * シードから生成する。`audioUrl` を指定した場合はそちらを優先して再生する。
 */
export const CHANNELS = [
  {
    id: 'lofi',
    name: 'Lo-Fi Beats',
    description: '作業と勉強のための、ゆるいビート',
    accent: '#7aa2f7',
    preset: { bpm: 76, root: 57, scale: 'minorPentatonic', drums: true, padLevel: 0.5 },
    trackDurationMs: 3 * 60 * 1000,
    audioUrl: null,
  },
  {
    id: 'ambient',
    name: 'Ambient Drift',
    description: 'ビートのない、たゆたうパッド',
    accent: '#9ece6a',
    preset: { bpm: 52, root: 53, scale: 'lydian', drums: false, padLevel: 0.85 },
    trackDurationMs: 5 * 60 * 1000,
    audioUrl: null,
  },
  {
    id: 'jazz',
    name: 'Late Night Jazz',
    description: '深夜のバー、少し早いテンポ',
    accent: '#e0af68',
    preset: { bpm: 96, root: 55, scale: 'dorian', drums: true, padLevel: 0.35 },
    trackDurationMs: 4 * 60 * 1000,
    audioUrl: null,
  },
  {
    id: 'rain',
    name: 'Rain & Piano',
    description: '雨音とまばらなピアノ',
    accent: '#7dcfff',
    preset: { bpm: 60, root: 60, scale: 'majorPentatonic', drums: false, padLevel: 0.6 },
    trackDurationMs: 4 * 60 * 1000,
    audioUrl: null,
  },
];

const TITLE_HEAD = [
  '夜明け前', '窓辺', '雨の', '遠い', '静かな', '午前3時の', '帰り道の',
  '曇り空と', '海辺の', 'まどろむ', '灯りと', '冬の',
];
const TITLE_TAIL = [
  'コーヒー', '信号', '足音', '手紙', 'ラジオ', '教室', '交差点',
  'ひとりごと', '待ち合わせ', '電車', '公園', 'ノート',
];

export function getChannel(id) {
  return CHANNELS.find((c) => c.id === id) || null;
}

/**
 * 現在のトラックを時刻から決定論的に求める。
 *
 * トラック番号は UNIX 時刻を尺で割った商なので、サーバーを再起動しても
 * 別のプロセスで動かしても、同じ時刻なら必ず同じ曲・同じ再生位置になる。
 */
export function currentTrack(channel, now = Date.now()) {
  const duration = channel.trackDurationMs;
  const index = Math.floor(now / duration);
  const startedAt = index * duration;
  const seed = hashSeed(`${channel.id}:${index}`);
  const rng = makeRng(seed);
  const title = `${pick(rng, TITLE_HEAD)}${pick(rng, TITLE_TAIL)}`;

  return {
    index,
    seed,
    title,
    startedAt,
    endsAt: startedAt + duration,
    duration,
  };
}

/** クライアントに渡すチャンネル情報 (再生に必要なものだけ) */
export function channelInfo(channel, now = Date.now()) {
  return {
    id: channel.id,
    name: channel.name,
    description: channel.description,
    accent: channel.accent,
    preset: channel.preset,
    audioUrl: channel.audioUrl,
    track: currentTrack(channel, now),
  };
}
