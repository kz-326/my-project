/**
 * 決定論的な擬似乱数。サーバーとクライアントで同じ実装を共有し、
 * 同じシードから同じ曲が再生されることを保証する。
 */

/** 文字列から 32bit の整数シードを作る (xmur3) */
export function hashSeed(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^= h >>> 16) >>> 0;
}

/** mulberry32: シードから [0,1) の乱数を返す関数を作る */
export function makeRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 配列から乱数で1つ選ぶ */
export function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length) % arr.length];
}
