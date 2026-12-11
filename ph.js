// Vietoris–Rips フィルトレーション + 標準的な列簡約によるパーシステントホモロジー
// 「半径 r の球を膨らませる」= 2点間距離 d の辺は r = d/2 で出現(球同士が接触)
'use strict';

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

function computePHCore(points, opts, autoQ) {
  const n = points.length;
  const maxDim = Math.min(Math.max(opts.maxDim ?? 1, 0), 2);
  const cap = opts.maxSimplices ?? 400000;
  if (n < 2) throw new Error('点は2個以上必要です');

  const D = new Float64Array(n * n);
  const all = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      let s = 0;
      for (let k = 0; k < points[i].length; k++) {
        const t = points[i][k] - points[j][k];
        s += t * t;
      }
      const d = Math.sqrt(s);
      D[i * n + j] = D[j * n + i] = d;
      all.push(d);
    }
  }
  all.sort((a, b) => a - b);

  // maxR 未指定なら、全ペア距離の下位25%点の半分を自動採用
  let maxR = Number(opts.maxR);
  if (!(maxR > 0)) maxR = all[Math.min(all.length - 1, Math.floor(all.length * autoQ))] / 2 || all[all.length - 1] / 2;

  const adj = new Uint8Array(n * n);
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++)
      if (i !== j && D[i * n + j] / 2 <= maxR) adj[i * n + j] = 1;

  // クリーク列挙(最大 maxDim+2 頂点 = maxDim+1 次元単体まで)
  const maxSize = maxDim + 2;
  const simp = [];
  function rec(cur, cand, val) {
    simp.push({ v: cur.slice(), dim: cur.length - 1, val });
    if (simp.length > cap)
      throw new Error(`単体の数が上限(${cap})を超えました。点を減らすか、最大rを小さくしてください`);
    if (cur.length >= maxSize) return;
    for (let idx = 0; idx < cand.length; idx++) {
      const w = cand[idx];
      let nv = val;
      for (const u of cur) nv = Math.max(nv, D[u * n + w] / 2);
      const nc = [];
      for (let k = idx + 1; k < cand.length; k++)
        if (adj[w * n + cand[k]]) nc.push(cand[k]);
      cur.push(w);
      rec(cur, nc, nv);
      cur.pop();
    }
  }
  for (let i = 0; i < n; i++) {
    const cand = [];
    for (let j = i + 1; j < n; j++) if (adj[i * n + j]) cand.push(j);
    rec([i], cand, 0);
  }

  // フィルトレーション順: 出現r → 次元 → 辞書順(面が必ず先に来る)
  simp.sort((a, b) => {
    if (a.val !== b.val) return a.val - b.val;
    if (a.dim !== b.dim) return a.dim - b.dim;
    for (let k = 0; k < a.v.length; k++) if (a.v[k] !== b.v[k]) return a.v[k] - b.v[k];
    return 0;
  });
  const N = simp.length;
  const index = new Map();
  simp.forEach((s, i) => index.set(s.v.join(','), i));

  function boundary(j) {
    const v = simp[j].v;
    const col = [];
    for (let k = 0; k < v.length; k++) {
      const f = v.slice(0, k).concat(v.slice(k + 1));
      col.push(index.get(f.join(',')));
    }
    return col.sort((a, b) => a - b);
  }

  // 列簡約(clearing 付き): 高次元から順に処理
  const pivotOwner = new Int32Array(N).fill(-1);
  const cleared = new Uint8Array(N);
  const paired = new Uint8Array(N);
  const cols = new Array(N);
  const bars = [];
  for (let d = maxDim + 1; d >= 1; d--) {
    for (let j = 0; j < N; j++) {
      if (simp[j].dim !== d || cleared[j]) continue;
      let col = boundary(j);
      while (col.length) {
        const o = pivotOwner[col[col.length - 1]];
        if (o < 0) break;
        col = symdiff(col, cols[o]);
      }
      if (col.length) {
        const l = col[col.length - 1];
        pivotOwner[l] = j;
        cols[j] = col;
        cleared[l] = 1;
        paired[l] = paired[j] = 1;
        const b = simp[l].val, de = simp[j].val;
        if (de > b) bars.push({ dim: simp[l].dim, birth: b, death: de });
      }
    }
  }
  for (let i = 0; i < N; i++)
    if (!paired[i] && simp[i].dim <= maxDim)
      bars.push({ dim: simp[i].dim, birth: simp[i].val, death: null }); // null = ∞(maxRまで生存)

  bars.sort((a, b) => a.dim - b.dim || a.birth - b.birth || (b.death ?? Infinity) - (a.death ?? Infinity));
  return { bars, maxR, nPoints: n, nSimplices: N };
}

// maxR 未指定なら、単体数が上限に収まる最大の r を自動で探す
function computePH(points, opts = {}) {
  if (Number(opts.maxR) > 0) return computePHCore(points, opts, 0);
  let last;
  for (const q of [0.6, 0.45, 0.3, 0.2, 0.12, 0.07, 0.04, 0.02]) {
    try { return computePHCore(points, opts, q); } catch (e) { last = e; }
  }
  throw last;
}

module.exports = { computePH };
