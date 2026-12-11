// フォントの輪郭(ベジェ曲線)から直接、太らせた字形の H0 / H1 を計算する(画素は使わない)
// 輪郭上の点のドロネー分割(アルファ複体)。字形の内側は r=0 で埋まっているとする。
// 座標は 96×96 の枠(画面の r の単位と同じ)。誤差は輪郭の点間隔 STEP 程度以下。
(function (root) {
  'use strict';
  const STEP = 0.15;   // 輪郭の点間隔の標準値

  // fontkit のパス命令 → 枠の中央に収めた命令列
  function normalize(commands, bbox) {
    const k = 0.72 * 96 / Math.max(bbox.maxX - bbox.minX, bbox.maxY - bbox.minY);
    const cx = (bbox.minX + bbox.maxX) / 2, cy = (bbox.minY + bbox.maxY) / 2;
    return commands.map((c) => ({
      command: c.command,
      args: c.args.map((v, i) => (i % 2 ? 48 - (v - cy) * k : 48 + (v - cx) * k)),
    }));
  }

  // 曲線を STEP 間隔以下の折れ線にする
  function flatten(cmds, step = STEP) {
    const polys = [];
    let p = null, x = 0, y = 0;
    const curve = (pts) => {
      let len = 0;
      for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      const n = Math.max(1, Math.ceil(len / step));
      for (let s = 1; s <= n; s++) {
        const t = s / n;
        let q = pts;
        while (q.length > 1) q = q.slice(1).map((b, i) => [q[i][0] + (b[0] - q[i][0]) * t, q[i][1] + (b[1] - q[i][1]) * t]);
        p.push(q[0]);
      }
      [x, y] = pts[pts.length - 1];
    };
    const close = () => {
      if (p && p.length > 1) {
        const a = p[0];
        if (x !== a[0] || y !== a[1]) curve([[x, y], a]);
        p.pop();
        polys.push(p);
      }
      p = null;
    };
    for (const { command, args: a } of cmds) {
      if (command === 'moveTo') { close(); x = a[0]; y = a[1]; p = [[x, y]]; }
      else if (command === 'closePath') close();
      else {
        const pts = [[x, y]];
        for (let i = 0; i < a.length; i += 2) pts.push([a[i], a[i + 1]]);
        curve(pts);
      }
    }
    close();
    return polys;
  }

  // 非ゼロ巻き数(重なった画にも対応)
  function inside(polys, x, y) {
    let w = 0;
    for (const p of polys) for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const a = p[j], b = p[i];
      if ((a[1] <= y) !== (b[1] <= y) && a[0] + (y - a[1]) / (b[1] - a[1]) * (b[0] - a[0]) > x) w += b[1] > a[1] ? 1 : -1;
    }
    return w !== 0;
  }

  function computeVectorPH(cmds, Delaunator, maxR, step = STEP) {
    const polys = flatten(cmds, step);
    const seen = new Set(), P = [];
    for (const poly of polys) for (const q of poly) {
      const key = Math.round(q[0] * 1e4) + ',' + Math.round(q[1] * 1e4);
      if (!seen.has(key)) { seen.add(key); P.push(q); }
    }
    if (P.length < 3) throw new Error('この文字の輪郭がフォントにありません');
    if (!(maxR > 0)) maxR = 0.14 * 96;

    const { triangles: T, halfedges: H } = Delaunator.from(P);
    const nt = T.length / 3;

    const E = 1e-5;
    const onOrIn = (x, y) => [[E, E], [-E, E], [E, -E], [-E, -E]].some(([dx, dy]) => inside(polys, x + dx, y + dy));

    // 三角形の出現値: 字形の内側は 0、外側は外接円の半径
    const tv = new Float64Array(nt);
    for (let t = 0; t < nt; t++) {
      const a = P[T[3 * t]], b = P[T[3 * t + 1]], c = P[T[3 * t + 2]];
      const area2 = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
      const l = (u, v) => Math.hypot(u[0] - v[0], u[1] - v[1]);
      const longest = Math.max(l(a, b), l(b, c), l(c, a));
      if (area2 / longest < 1e-6) {   // 3点がほぼ一直線(直線の輪郭上)
        const covered = [[a, b], [b, c], [c, a]].every(([u, v]) => onOrIn((u[0] + v[0]) / 2, (u[1] + v[1]) / 2));
        tv[t] = covered ? 0 : longest / 2;
      } else if (!inside(polys, (a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3)) {
        tv[t] = l(a, b) * l(b, c) * l(c, a) / (2 * area2);
      }
    }

    // 辺の出現値
    const next = (e) => (e % 3 === 2 ? e - 2 : e + 1);
    const edges = [];
    for (let e = 0; e < T.length; e++) {
      const o = H[e];
      if (o >= 0 && o < e) continue;
      const i = T[e], j = T[next(e)], a = P[i], b = P[j];
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, half = Math.hypot(a[0] - b[0], a[1] - b[1]) / 2;
      const t1 = (e / 3) | 0, t2 = o < 0 ? nt : (o / 3) | 0;   // nt = 外側の面
      let v = Math.min(tv[t1], t2 < nt ? tv[t2] : Infinity);
      const gabriel = [e, o].every((h) => {
        if (h < 0) return true;
        const c = P[T[next(next(h))]];
        return Math.hypot(c[0] - mx, c[1] - my) >= half;
      });
      if (gabriel) v = Math.min(v, half);
      edges.push({ i, j, t1, t2, v });
    }
    edges.sort((a, b) => a.v - b.v);

    const find = (par, i) => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
    const bars = [];
    const push = (dim, birth, death) => {
      if (birth > maxR) return;
      const d = death > maxR ? null : death;
      if (d === null || d - birth > step) bars.push({ dim, birth, death: d });   // 点間隔以下はノイズ
    };

    // H0: 辺を小さい順につなぐ
    const par = Int32Array.from({ length: P.length }, (_, i) => i);
    const positive = [];
    for (const e of edges) {
      const a = find(par, e.i), b = find(par, e.j);
      if (a === b) { positive.push(e); continue; }
      par[a] = b;
      push(0, 0, e.v);
    }
    push(0, 0, Infinity);

    // H1: 双対グラフ(面どうし)を大きい順につなぐ
    const dp = Int32Array.from({ length: nt + 1 }, (_, i) => i);
    const val = (t) => (t === nt ? Infinity : tv[t]);
    for (let k = positive.length - 1; k >= 0; k--) {
      const e = positive[k];
      let a = find(dp, e.t1), b = find(dp, e.t2);
      if (a === b) continue;
      if (val(a) < val(b)) [a, b] = [b, a];   // a が残る(後で埋まる方)
      dp[b] = a;
      push(1, e.v, val(b));
    }

    const dd = (b) => (b.death === null ? 1e9 : b.death);
    bars.sort((a, b) => a.dim - b.dim || a.birth - b.birth || dd(b) - dd(a));
    return { bars, maxR, nPoints: P.length };
  }

  // 大きく描いた文字の濃さ(0〜255)から輪郭線を取り出す(画素の間は補間)
  function trace(alpha, S) {
    const next = new Map(), pos = new Map();
    for (let y = 0; y + 1 < S; y++) for (let x = 0; x + 1 < S; x++) {
      const i = y * S + x;
      const v = [alpha[i], alpha[i + 1], alpha[i + S + 1], alpha[i + S]];   // 左上・右上・右下・左下
      const n = (v[0] > 127) + (v[1] > 127) + (v[2] > 127) + (v[3] > 127);
      if (n === 0 || n === 4) continue;
      const c = [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]];
      const ids = [2 * i, 2 * (i + 1) + 1, 2 * (i + S), 2 * i + 1];
      const cross = [];
      for (let e = 0; e < 4; e++) {
        const f = (e + 1) % 4;
        if ((v[e] > 127) === (v[f] > 127)) continue;
        const t = (127.5 - v[e]) / (v[f] - v[e]);
        pos.set(ids[e], [c[e][0] + (c[f][0] - c[e][0]) * t + 0.5, c[e][1] + (c[f][1] - c[e][1]) * t + 0.5]);
        cross.push({ id: ids[e], leaving: v[e] > 127 });
      }
      cross.forEach((a, k) => { if (a.leaving) next.set(a.id, cross[(k + 1) % cross.length].id); });
    }
    const cmds = [];
    const bbox = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    while (next.size) {
      const start = next.keys().next().value;
      const loop = [];
      for (let id = start; next.has(id);) { loop.push(pos.get(id)); const n = next.get(id); next.delete(id); id = n; }
      if (loop.length < 8) continue;   // ごく小さい点は無視
      const pts = simplify(loop, 0.35);
      pts.forEach(([x, y], k) => {
        cmds.push({ command: k ? 'lineTo' : 'moveTo', args: [x, -y] });   // フォントと同じ y 上向き
        bbox.minX = Math.min(bbox.minX, x); bbox.maxX = Math.max(bbox.maxX, x);
        bbox.minY = Math.min(bbox.minY, -y); bbox.maxY = Math.max(bbox.maxY, -y);
      });
      cmds.push({ command: 'closePath', args: [] });
    }
    return { commands: cmds, bbox };
  }

  // 折れ線の間引き(ずれが tol 画素以内)
  function simplify(p, tol) {
    const q = p.concat([p[0]]), keep = new Uint8Array(q.length);
    const mid = q.length >> 1;
    keep[0] = keep[mid] = keep[q.length - 1] = 1;
    const stack = [[0, mid], [mid, q.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop();
      const dx = q[b][0] - q[a][0], dy = q[b][1] - q[a][1], len = Math.hypot(dx, dy) || 1;
      let far = 0, at = -1;
      for (let i = a + 1; i < b; i++) {
        const d = Math.abs(dx * (q[i][1] - q[a][1]) - dy * (q[i][0] - q[a][0])) / len;
        if (d > far) { far = d; at = i; }
      }
      if (far > tol) { keep[at] = 1; stack.push([a, at], [at, b]); }
    }
    return q.slice(0, -1).filter((_, i) => keep[i]);
  }

  const api = { trace, normalize, flatten, computeVectorPH };
  if (typeof module !== 'undefined') module.exports = api; else root.VectorPH = api;
})(this);
