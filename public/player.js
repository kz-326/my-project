import { hashSeed, makeRng, pick } from './random.js';

const SCALES = {
  minorPentatonic: [0, 3, 5, 7, 10],
  majorPentatonic: [0, 2, 4, 7, 9],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
};

// 度数で表した進行。バーごとに 1 つ使う。
const PROGRESSIONS = [
  [0, 5, 3, 4],
  [0, 3, 4, 3],
  [0, 4, 5, 3],
  [5, 3, 0, 4],
];

const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);

/**
 * シードと再生位置から BGM を組み立てるプレイヤー。
 *
 * 同じシード・同じ小節番号なら必ず同じ音が鳴るので、
 * 途中から参加したリスナーも他の人と同じ位置の演奏を聴ける。
 */
export class BgmPlayer {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.channel = null;
    this.track = null;
    /** サーバー時刻 - クライアント時刻 */
    this.clockOffset = 0;
    this.playing = false;
    this.volume = 0.7;
    this.timer = null;
    this.nextBeat = 0;
    this.ctxTimeAtTrackStart = 0;
    this.audioEl = null;
    this.onBeat = null;
  }

  /** 音源URLのあるチャンネルは通常再生、無ければ生成音源 */
  get usesElement() {
    return Boolean(this.channel?.audioUrl);
  }

  setClockOffset(offset) {
    this.clockOffset = offset;
  }

  /** サーバー時刻での現在時刻 */
  serverNow() {
    return Date.now() + this.clockOffset;
  }

  /** 現在トラックの経過秒数 */
  elapsed() {
    if (!this.track) return 0;
    return Math.max(0, (this.serverNow() - this.track.startedAt) / 1000);
  }

  setChannel(channel) {
    this.channel = channel;
    this.track = channel.track;
    if (this.playing) this.restart();
  }

  setTrack(track) {
    this.track = track;
    if (this.playing) this.restart();
  }

  setVolume(v) {
    this.volume = Math.min(1, Math.max(0, v));
    if (this.master) {
      this.master.gain.setTargetAtTime(this.volume * 0.6, this.ctx.currentTime, 0.05);
    }
    if (this.audioEl) this.audioEl.volume = this.volume;
  }

  async play() {
    if (!this.channel) return;
    this.playing = true;

    if (this.usesElement) {
      this.startElement();
      return;
    }

    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume * 0.6;

      // 全体を少しだけ丸めて、耳に痛い帯域を落とす
      const shelf = this.ctx.createBiquadFilter();
      shelf.type = 'highshelf';
      shelf.frequency.value = 3200;
      shelf.gain.value = -6;

      this.master.connect(shelf).connect(this.ctx.destination);
      this.noiseBuffer = this.createNoiseBuffer();
    }
    await this.ctx.resume();
    this.restart();
  }

  pause() {
    this.playing = false;
    clearInterval(this.timer);
    this.timer = null;
    if (this.audioEl) {
      this.audioEl.pause();
    }
    if (this.ctx) this.ctx.suspend();
  }

  /** 現在位置に合わせてスケジューラを組み直す */
  restart() {
    if (this.usesElement) {
      this.startElement();
      return;
    }
    if (!this.ctx) return;

    clearInterval(this.timer);
    const beatDur = 60 / this.channel.preset.bpm;
    const elapsed = this.elapsed();

    // いま鳴らすべき拍から開始する (過去の拍は鳴らさない)
    this.nextBeat = Math.ceil(elapsed / beatDur);
    this.ctxTimeAtTrackStart = this.ctx.currentTime - elapsed;

    this.timer = setInterval(() => this.schedule(), 100);
    this.schedule();
  }

  startElement() {
    if (!this.audioEl) {
      this.audioEl = new Audio();
      this.audioEl.crossOrigin = 'anonymous';
      this.audioEl.loop = false;
    }
    if (this.audioEl.src !== this.channel.audioUrl) {
      this.audioEl.src = this.channel.audioUrl;
    }
    this.audioEl.volume = this.volume;
    // 全員が同じ位置を聴けるように経過時間へシークする
    const target = this.elapsed();
    if (Math.abs(this.audioEl.currentTime - target) > 1.5) {
      this.audioEl.currentTime = target;
    }
    this.audioEl.play().catch(() => {});
  }

  /** 先読みして拍をスケジュールする */
  schedule() {
    if (!this.playing || !this.ctx) return;

    const preset = this.channel.preset;
    const beatDur = 60 / preset.bpm;
    const lookahead = 0.35;
    const horizon = this.ctx.currentTime + lookahead;

    while (this.ctxTimeAtTrackStart + this.nextBeat * beatDur < horizon) {
      const beat = this.nextBeat;
      const when = this.ctxTimeAtTrackStart + beat * beatDur;
      if (when > this.ctx.currentTime) {
        this.playBeat(beat, when, beatDur, preset);
      }
      this.nextBeat += 1;

      // トラックの尺を超えたら止める (サーバーから次のトラックが来る)
      if (beat * beatDur > this.track.duration / 1000 + 2) {
        clearInterval(this.timer);
        this.timer = null;
        return;
      }
    }
  }

  playBeat(beat, when, beatDur, preset) {
    const scale = SCALES[preset.scale] || SCALES.minorPentatonic;
    const bar = Math.floor(beat / 4);
    const beatInBar = beat % 4;

    // 位置から直接乱数を作るので、途中参加でも同じ音になる
    const barRng = makeRng(hashSeed(`${this.track.seed}:bar:${bar}`));
    const beatRng = makeRng(hashSeed(`${this.track.seed}:beat:${beat}`));

    const progression = PROGRESSIONS[this.track.seed % PROGRESSIONS.length];
    const degree = progression[bar % progression.length];
    const chordRoot = preset.root + scale[degree % scale.length];

    // パッド: 小節頭でコードを鳴らす
    if (beatInBar === 0) {
      const voices = [0, 2, 4].map((i) => chordRoot + scale[(degree + i) % scale.length] + (i === 4 ? 12 : 0));
      voices.forEach((note, i) => {
        this.pad(midiToFreq(note + (i === 2 ? 12 : 0)), when, beatDur * 4.2, preset.padLevel * (0.5 - i * 0.1));
      });
    }

    // メロディ: 拍ごとに確率で 1 音
    const melodyChance = preset.drums ? 0.55 : 0.3;
    if (beatRng() < melodyChance) {
      const octave = beatRng() < 0.25 ? 12 : 0;
      const note = preset.root + 12 + scale[Math.floor(beatRng() * scale.length)] + octave;
      const swing = beatInBar % 2 === 1 ? beatDur * 0.08 : 0;
      this.pluck(midiToFreq(note), when + swing, beatDur * (0.8 + barRng() * 0.6));
    }

    if (preset.drums) {
      if (beatInBar === 0 || (beatInBar === 2 && beatRng() < 0.8)) this.kick(when);
      if (beatInBar === 2) this.snare(when);
      // 8分でハット
      this.hat(when, 0.12);
      if (beatRng() < 0.7) this.hat(when + beatDur / 2, 0.08);
    } else if (beat % 8 === 0) {
      // ビートなしのチャンネルは、たまに空気音を混ぜる
      this.air(when, beatDur * 6);
    }

    if (this.onBeat && beatInBar === 0) this.onBeat(bar);
  }

  // -------------------------------------------------------------- 音色

  createNoiseBuffer() {
    const len = this.ctx.sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  noiseSource() {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    return src;
  }

  pad(freq, when, dur, level) {
    if (level <= 0) return;
    const gain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    filter.Q.value = 0.6;

    gain.gain.setValueAtTime(0, when);
    gain.gain.linearRampToValueAtTime(level * 0.18, when + dur * 0.35);
    gain.gain.linearRampToValueAtTime(0, when + dur);

    [0, 0.5, -0.5].forEach((detune) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      osc.detune.value = detune * 12;
      osc.connect(filter);
      osc.start(when);
      osc.stop(when + dur + 0.05);
    });

    filter.connect(gain).connect(this.master);
  }

  pluck(freq, when, dur) {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();

    osc.type = 'triangle';
    osc.frequency.value = freq;
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2600, when);
    filter.frequency.exponentialRampToValueAtTime(600, when + dur);

    gain.gain.setValueAtTime(0, when);
    gain.gain.linearRampToValueAtTime(0.16, when + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + dur);

    osc.connect(filter).connect(gain).connect(this.master);
    osc.start(when);
    osc.stop(when + dur + 0.05);
  }

  kick(when) {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.frequency.setValueAtTime(140, when);
    osc.frequency.exponentialRampToValueAtTime(45, when + 0.12);
    gain.gain.setValueAtTime(0.5, when);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.3);
    osc.connect(gain).connect(this.master);
    osc.start(when);
    osc.stop(when + 0.35);
  }

  snare(when) {
    const src = this.noiseSource();
    const gain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1900;
    gain.gain.setValueAtTime(0.12, when);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.16);
    src.connect(filter).connect(gain).connect(this.master);
    src.start(when);
    src.stop(when + 0.2);
  }

  hat(when, level) {
    const src = this.noiseSource();
    const gain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 7000;
    gain.gain.setValueAtTime(level, when);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.05);
    src.connect(filter).connect(gain).connect(this.master);
    src.start(when);
    src.stop(when + 0.08);
  }

  air(when, dur) {
    const src = this.noiseSource();
    const gain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 500;
    filter.Q.value = 0.4;
    gain.gain.setValueAtTime(0, when);
    gain.gain.linearRampToValueAtTime(0.05, when + dur * 0.4);
    gain.gain.linearRampToValueAtTime(0, when + dur);
    src.connect(filter).connect(gain).connect(this.master);
    src.start(when);
    src.stop(when + dur + 0.1);
  }
}

export { SCALES, PROGRESSIONS, pick };
