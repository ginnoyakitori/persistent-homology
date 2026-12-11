const express = require('express');
const path = require('path');
const { computePH } = require('./ph');

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.post('/api/ph', (req, res) => {
  try {
    const { points, maxDim, maxR } = req.body || {};
    if (!Array.isArray(points) || points.length < 2) throw new Error('点が足りません');
    if (points.length > 500) throw new Error('点は500個までです');
    const dimN = points[0].length;
    if (![1, 2, 3].includes(dimN)) throw new Error('座標は1〜3次元で指定してください');
    for (const p of points) {
      if (!Array.isArray(p) || p.length !== dimN || p.some((x) => !Number.isFinite(x)))
        throw new Error('座標の次元・数値が揃っていません');
    }
    res.json(computePH(points, { maxDim: Number(maxDim) || 0, maxR: Number(maxR) || 0 }));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.listen(process.env.PORT || 3000, () => console.log('listening'));
