const express = require('express');
const path = require('path');
const { computeGlyphPH } = require('./glyph');

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ink: '0'/'1' が w*h 個並んだ文字列(1 = 文字の線)
app.post('/api/glyph', (req, res) => {
  try {
    const { ink, w, h, maxR } = req.body || {};
    if (!Number.isInteger(w) || !Number.isInteger(h) || w < 8 || h < 8 || w > 320 || h > 320)
      throw new Error('画像サイズが不正です');
    if (typeof ink !== 'string' || ink.length !== w * h) throw new Error('画像データが不正です');
    const arr = Uint8Array.from(ink, (c) => (c === '1' ? 1 : 0));
    res.json(computeGlyphPH(arr, w, h, Number(maxR) || 0));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.listen(process.env.PORT || 3000, () => console.log('listening'));
