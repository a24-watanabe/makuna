'use strict';
// 横長の幕（485系・12系・14系・24系・115系など）の配置。共通部分は ../common/roll.js

// 配置は国鉄時代の485系・ブルートレインの幕を実測した比率。
// 3300×1000 の座標で書き、幕の大きさに合わせて中央に拡大縮小する。
// U は左側の横線の長さで、ほかの寸法はすべてこれを基準にしている。
const U = 880, LX = 290, TOP = 126;

const LAYOUT = {
  base: [3300, 1000],
  defaults: { 幕サイズ: '2772x840', Hゴム幅: '100', 角丸: '150' },
  number: { cx: 3190, cy: 500, h: 28, maxW: 100 },
  drawFrame,
  sample: `
[設定]
間隔 = 10
[コマ]
全面 = 回送
[コマ]
種別 = 特急
愛称 = ひばり
Lマーク = あり
行先 = 上野
行先英字 = FOR UENO
[コマ]
種別 = 特急
愛称 = 白鳥
行先 = 大阪
行先英字 = FOR ŌSAKA
[コマ]
全面 = 臨時
`,
};

function drawFrame(g, f, { red, navy }) {
  if (f.帯 !== undefined) {                // 色帯に白抜き文字（「これ以上巻くな!!」など）
    g.fillStyle = color(f.帯色, red);
    g.fillRect(232, 482, 2836, 257);
    drawCells(g, f.帯, { cx: 1650, cy: 610, h: 174, cw: 237, total: 2730, color: color(f.文字色, '#f7f7f4') });
  } else if (f.全面 !== undefined) {
    const n = [...f.全面].length;
    drawCells(g, f.全面, { cx: 1650, cy: 500, h: U * 0.73, cw: U * 0.92,
      total: U * (n === 2 ? 2.7 : 3.05), color: color(f.文字色, navy) });
  } else if (f.種別 || f.愛称 || f.行先) {
    // ---- 左側：種別 / 英字 / 線 / 愛称 ----
    const lcx = LX + U / 2;
    if (f.種別) {
      const n = [...f.種別].length;
      drawCells(g, f.種別, { cx: lcx, cy: TOP + U * 0.11, h: U * 0.22, cw: U * 0.235,
        total: U * (n <= 3 ? 0.74 : 0.94), color: color(f.種別色, red) });
    }
    const sub = f.種別英字 !== undefined ? f.種別英字 : (cfg[f.種別 + '英字'] || SUB_EN[f.種別] || '');
    if (sub && sub !== 'なし') {
      drawTracked(g, sub, { cx: lcx, cy: TOP + U * 0.325, h: U * 0.078, sx: 0.86, track: 0.02, maxW: U * 0.88,
        font: 'Arial, Helvetica, sans-serif', weight: 400, color: color(f.種別英字色, color(f.種別色, red)) });
    }
    g.fillStyle = color(f.線色, navy);
    g.fillRect(LX, TOP + U * 0.405, U, U * 0.024);
    if (f.愛称) {
      const col = color(f.愛称色, red), n = [...f.愛称].length, cy = TOP + U * 0.665;
      const mark = f.マーク || (f.Lマーク === 'あり' ? 'L' : '');
      let x0, x1, mw = 0;
      if (mark && mark !== 'なし') {       // 4文字以上は実物どおり横線の左右に少しはみ出す
        const mx = LX - U * (n >= 4 ? 0.06 : 0);
        mw = drawMark(g, mark, mx, cy, U * (isLMark(mark) ? 0.265 : 0.245), color(f.マーク色, col));
        x0 = mx + mw + U * 0.035;
        x1 = LX + U * (n >= 4 ? 1.08 : 1);
      }
      if (!mw) {
        const t = U * (n <= 2 ? 0.75 : n === 3 ? 0.82 : n === 4 ? 0.96 : 1.06);
        x0 = lcx - t / 2; x1 = lcx + t / 2;
      }
      drawCells(g, f.愛称, { cx: (x0 + x1) / 2, cy, h: U * 0.33, cw: U * 0.27, total: x1 - x0, color: col });
    }
    // ---- 右側：行先 / 経由 / 英字 ----
    const rw = U * 1.87, rcx = LX + U * 1.175 + rw / 2, via = !!f.経由;
    const dest = color(f.行先色, navy);
    if (f.行先) {                          // 経由が入るときは幅はそのままで高さだけ縮める
      const h = U * (via ? 0.44 : 0.61);
      drawCells(g, f.行先, { cx: rcx, cy: TOP + h / 2, h, cw: U * 0.64, total: rw, color: dest });
    }
    if (via) {
      drawTracked(g, f.経由, { cx: rcx, cy: TOP + U * 0.56, h: U * 0.125, track: 0.1, maxW: rw * 0.9,
        ref: '国', font: jpFont(), weight: cfg.太さ, color: dest });
    }
    if (f.行先英字) {
      drawTracked(g, f.行先英字, { cx: rcx, cy: TOP + U * 0.775, h: U * 0.14, track: 0.2, word: 0.25, maxW: rw * 0.98,
        font: enFont(), weight: 700, color: color(f.英字色, navy) });
    }
  }
}
