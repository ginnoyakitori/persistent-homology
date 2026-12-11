// 文字(白黒画像)の線を半径 r で太らせたときの、島(H0)と穴(H1)のパーシステントホモロジー。
// 1. ユークリッド距離変換: 各画素から最も近いインク画素までの距離 f
// 2. 画素を頂点、4近傍を辺、2x2を面とする立方体複体。値 = 構成画素の f の最大値
//    {f <= r} がちょうど「インクを半径 r 太らせた領域」になる
// 3. 列簡約で birth/death のペアを求める
'use strict';

function edt(ink, w, h) {
  const INF = 1e20;
  const f = new Float64Array(w * h);
  for (let i = 0; i < w * h; i++) f[i] = ink[i] ? 0 : INF;
  const n = Math.max(w, h);
  const v = new Int32Array(n), z = new Float64Array(n + 1), g = new Float64Array(n), d = new Float64Array(n);

  function dt1(len) {
    let k = 0;
    v[0] = 0; z[0] = -INF; z[1] = INF;
    for (let q = 1; q < len; q++) {
      let s = ((g[q] + q * q) - (g[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) {
        k--;
        s = ((g[q] + q * q) - (g[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k++; v[k] = q; z[k] = s; z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < len; q++) {
      while (z[k + 1] < q) k++;
      d[q] = (q - v[k]) * (q - v[k]) + g[v[k]];
    }
  }
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) g[y] = f[y * w + x];
    dt1(h);
    for (let y = 0; y < h; y++) f[y * w + x] = d[y];
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) g[x] = f[y * w + x];
    dt1(w);
    for (let x = 0; x < w; x++) f[y * w + x] = d[x];
  }
  const out = new Float64Array(w * h);
  for (let i = 0; i < w * h; i++) out[i] = Math.sqrt(f[i]);
  return out;
}

function symdiff(a, b) {
  const r = [];
  let i = 0, j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] < b[j]) r.push(a[i++]);
    else if (a[i] > b[j]) r.push(b[j++]);
    else { i++; j++; }
  }
  while (i < a.length) r.push(a[i++]);
  while (j < b.length) r.push(b[j++]);
  return r;
}

function computeGlyphPH(ink, w, h, maxR) {
  if (!ink.some((x) => x)) throw new Error('文字が描画できませんでした(この文字に対応するフォントがない可能性があります)');
  const dist = edt(ink, w, h);
  if (!(maxR > 0)) maxR = 0.14 * Math.max(w, h);

  const val = [], dim = [], bnd = [];
  const add = (v, d, b) => { val.push(v); dim.push(d); bnd.push(b); return val.length - 1; };
  const inc = (i) => dist[i] <= maxR;

  const vid = new Int32Array(w * h).fill(-1);
  for (let i = 0; i < w * h; i++) if (inc(i)) vid[i] = add(dist[i], 0, []);

  const eh = new Int32Array(w * h).fill(-1), ev = new Int32Array(w * h).fill(-1);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (vid[i] < 0) continue;
    if (x + 1 < w && vid[i + 1] >= 0) eh[i] = add(Math.max(dist[i], dist[i + 1]), 1, [vid[i], vid[i + 1]]);
    if (y + 1 < h && vid[i + w] >= 0) ev[i] = add(Math.max(dist[i], dist[i + w]), 1, [vid[i], vid[i + w]]);
  }
  for (let y = 0; y + 1 < h; y++) for (let x = 0; x + 1 < w; x++) {
    const i = y * w + x;
    if (eh[i] >= 0 && eh[i + w] >= 0 && ev[i] >= 0 && ev[i + 1] >= 0)
      add(Math.max(dist[i], dist[i + 1], dist[i + w], dist[i + w + 1]), 2, [eh[i], eh[i + w], ev[i], ev[i + 1]]);
  }

  const N = val.length;
  const order = Array.from({ length: N }, (_, i) => i);
  order.sort((a, b) => val[a] - val[b] || dim[a] - dim[b] || a - b);
  const rank = new Int32Array(N);
  order.forEach((id, r) => { rank[id] = r; });

  const cv = new Float64Array(N), cd = new Uint8Array(N), cb = new Array(N);
  for (let r = 0; r < N; r++) {
    const id = order[r];
    cv[r] = val[id]; cd[r] = dim[id];
    cb[r] = bnd[id].map((x) => rank[x]).sort((a, b) => a - b);
  }

  const pivotOwner = new Int32Array(N).fill(-1);
  const cleared = new Uint8Array(N), paired = new Uint8Array(N);
  const cols = new Array(N);
  const bars = [];
  for (let d = 2; d >= 1; d--) {
    for (let j = 0; j < N; j++) {
      if (cd[j] !== d || cleared[j]) continue;
      let col = cb[j];
      while (col.length) {
        const o = pivotOwner[col[col.length - 1]];
        if (o < 0) break;
        col = symdiff(col, cols[o]);
      }
      if (col.length) {
        const l = col[col.length - 1];
        pivotOwner[l] = j; cols[j] = col; cleared[l] = 1; paired[l] = paired[j] = 1;
        if (cv[j] > cv[l]) bars.push({ dim: cd[l], birth: cv[l], death: cv[j] });
      }
    }
  }
  for (let r = 0; r < N; r++)
    if (!paired[r] && cd[r] <= 1) bars.push({ dim: cd[r], birth: cv[r], death: null }); // null = ∞(maxRでも生存)

  const dd = (b) => (b.death === null ? Infinity : b.death);
  bars.sort((a, b) => a.dim - b.dim || a.birth - b.birth || (dd(a) === dd(b) ? 0 : dd(b) > dd(a) ? 1 : -1));
  return { bars, maxR, nCells: N, w, h, dist: Array.from(dist, (x) => Math.round(x * 100) / 100) };
}

module.exports = { computeGlyphPH };
