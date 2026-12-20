'use strict';
// 581系・583系の幕（ほぼ正方形）の配置。共通部分は ../common/roll.js

// 幕の現物の写真を台形補正し、幕の幅を 1000 とした座標で測った値で書いている（高さは約 790）。
// 窓から見えるのはそのうち 900×780 の範囲で、左上が (VX, VY)。
const VX = 43, VY = 9, VW = 900, VH = 780, CX = 502;

const LAYOUT = {
  base: [VW, VH],
  defaults: { 画面比: '1200x1100', 幕サイズ: '970x840', Hゴム幅: '80', 角丸: '80', Hゴム: '中間グレー', コマ番号: 'なし', 停止ずれ: '4' },
  number: { cx: 880, cy: 421, h: 18, maxW: 32 },
  // 583系の実車の写真から。中央が白く飛び、左右は緑がかって広く、上下は縁の近くだけ暗くなる
  lights: {
    蛍光灯: (u, v) => {
      const lit = smooth(u / 0.3 + 0.08) * smooth((1 - u) / 0.27 + 0.12) * smooth(v / 0.2 + 0.1) * smooth((1 - v) / 0.2 + 0.1);
      const end = 1 - 0.28 * (1 - smooth(v / 0.1)) - 0.24 * (1 - smooth((1 - v) / 0.09));
      const t = 1 - (1 - lit) ** 1.6;
      return [...[178, 197, 174].map(x => (x + (255 - x) * t) * end), 0.15 * t];
    },
  },
  drawFrame,
  sample: `
[設定]
間隔 = 10
[コマ]
全面 = 臨時
[コマ]
種別 = 特急
愛称 = しらさぎ
愛称英字 = SHIRASAGI
Lマーク = あり
行先 = 名古屋
行先英字 = FOR NAGOYA
[コマ]
種別 = 特急
愛称 = 有明
愛称英字 = ARIAKE
Lマーク = あり
左行先 = 西鹿児島
左行先英字 = NISHI-KAGOSHIMA
右行先 = 博多
右行先英字 = HAKATA
`,
};

const count = s => [...s].length;

function drawFrame(g, f, colors) {
  g.translate(-VX, -VY);
  if (f.帯 !== undefined) {                // 色帯に白抜き文字（「これ以上巻くな!!」など）
    // 裏返しにしたとき、実物と同じく窓の中央にくる
    g.fillStyle = color(f.帯色, colors.red);
    g.fillRect(VX + VW / 2 - 369, 168, 738, 114);
    drawCells(g, f.帯, { cx: VX + VW / 2, cy: 225, h: 76, cw: 68, total: 700, color: color(f.文字色, '#f7f7f4') });
  } else if (f.全面 !== undefined) {       // 実車の「臨時」は中央より少し下にある
    drawCells(g, f.全面, { cx: CX, cy: 487, h: 245, cw: 262,
      total: count(f.全面) <= 2 ? 695 : 760, color: color(f.文字色, colors.navy) });
  } else if (f.左行先 || f.右行先) {
    drawTwoWay(g, f, colors);
  } else {
    drawOneWay(g, f, colors);
  }
}

// 種別 / 種別英字 / 愛称 / 愛称英字。p は配置の寸法（下の2つの関数を参照）
function drawTitle(g, f, p, { red }) {
  const typeColor = color(f.種別色, red), nameColor = color(f.愛称色, red);
  if (f.種別) {
    drawCells(g, f.種別, { ...p.type, color: typeColor });
  }
  const sub = f.種別英字 !== undefined ? f.種別英字 : (cfg[f.種別 + '英字'] || SUB_EN[f.種別] || '');
  if (sub && sub !== 'なし') {
    drawTracked(g, sub, { ...p.typeEn, h: 27, sx: 1.15, track: 0.06,
      font: enFont(), weight: 700, color: color(f.種別英字色, typeColor) });
  }
  if (!f.愛称) return;
  const en = f.愛称英字 && f.愛称英字 !== 'なし' ? f.愛称英字 : '';
  const name = en ? p.nameWithEn : p.name;
  const mark = f.マーク || (f.Lマーク === 'あり' ? 'L' : '');
  let cx = p.type.cx, total = name.total(count(f.愛称));
  if (mark && mark !== 'なし') {           // マークは愛称と英字の2行分の高さで左に置く
    const w = drawMark(g, mark, p.mark.x, p.mark.cy, p.mark.h, color(f.マーク色, nameColor));
    if (w) {
      const x0 = p.mark.x + w + p.mark.gap;
      cx = (x0 + p.mark.right) / 2;
      total = p.mark.right - x0;
    }
  }
  drawCells(g, f.愛称, { cx, cy: name.cy, h: name.h, cw: name.cw, total, color: nameColor });
  if (en) {
    drawTracked(g, en, { cx, cy: p.nameEn.cy, h: p.nameEn.h, track: 0.25, maxW: total * p.nameEn.fill,
      font: enFont(), weight: 700, color: color(f.愛称英字色, nameColor) });
  }
}

// ---- 行先が1つ：中央に 種別 / 愛称 / （経由）/ 行先 / 英字 ----
function drawOneWay(g, f, colors) {
  drawTitle(g, f, {
    type: { cx: CX, cy: 95, h: 80, cw: 110, total: 328 },
    typeEn: { cx: CX, cy: 175, maxW: 400 },
    name: { cy: 278, h: 146, cw: 145, total: n => n <= 2 ? 450 : n <= 4 ? 556 : 660 },
    nameWithEn: { cy: 264, h: 104, cw: 132, total: n => n <= 2 ? 433 : n <= 4 ? 460 : 620 },
    nameEn: { cy: 349, h: 35, fill: 0.84 },
    mark: { x: 195, cy: 292, h: 151, gap: 46, right: 803 },
  }, colors);
  const dest = color(f.行先色, colors.navy), via = !!f.経由, en = !!f.行先英字;
  if (via) {
    drawTracked(g, f.経由, { cx: CX, cy: 406, h: 50, track: 0.08, maxW: 700,
      ref: '国', font: jpFont(), weight: cfg.太さ, color: dest });
  }
  if (f.行先) {                            // 経由と英字の両方があるときは、高さだけ縮める
    const [top, bottom] = via ? [445, en ? 650 : 702] : [388, 644];
    drawCells(g, f.行先, { cx: CX, cy: (top + bottom) / 2, h: bottom - top, cw: 300, total: 745, color: dest });
  }
  if (en) {
    drawTracked(g, f.行先英字, { cx: CX, cy: 702, h: 60, track: 0.2, word: 0.3, maxW: 745,
      font: enFont(), weight: 700, color: color(f.英字色, colors.navy) });
  }
}

// ---- 行先が2つ：上段に 種別・愛称 と片方の行先、下段にもう片方の行先。英字の下に矢印 ----
// 種別位置 = 左（標準）なら 右行先が上段、左行先が下段。右なら左右が入れ替わる
function drawTwoWay(g, f, colors) {
  const flip = f.種別位置 === '右';
  const X = x => flip ? 1000 - x : x;      // 中心のx座標。反転は配置だけで、文字は裏返さない
  const markX = flip ? 572 : 62;
  drawTitle(g, f, {
    type: { cx: X(264), cy: 100, h: 80, cw: 106, total: 278 },
    typeEn: { cx: X(264), cy: 176, maxW: 330 },
    name: { cy: 278, h: 120, cw: 115, total: () => 330 },
    nameWithEn: { cy: 272, h: 88, cw: 122, total: () => 320 },
    nameEn: { cy: 347, h: 33, fill: 0.78 },
    mark: { x: markX, cy: 295, h: 120, gap: 14, right: markX + 375 },
  }, colors);

  const [up, upEn, upSide] = flip ? [f.左行先, f.左行先英字, '左'] : [f.右行先, f.右行先英字, '右'];
  const [low, lowEn, lowSide] = flip ? [f.右行先, f.右行先英字, '右'] : [f.左行先, f.左行先英字, '左'];
  const dest = color(f.行先色, colors.navy), enColor = color(f.英字色, colors.navy);
  const arrowColor = color(f.矢印色, colors.red);
  const long = low && count(low) >= 4;     // 下段が長いときは実物と同じく矢印を短くして、ぶつからないようにする
  const len = long ? 245 : 340;
  const enStyle = { h: 53, track: 0.2, word: 0.25, font: enFont(), weight: 700, color: enColor };

  if (up) {
    drawCells(g, up, { cx: X(691), cy: 162, h: 210, cw: 215, total: count(up) <= 2 ? 452 : 474, color: dest });
    if (upEn) drawTracked(g, upEn, { ...enStyle, cx: X(702), cy: 319, maxW: 460 });
    drawArrow(g, upSide, flip ? 67 : 906, 375, len, arrowColor);
  }
  if (low) {                               // 4文字以上は外側の端をそろえたまま、内側へ広げる
    const cx = X(long ? 358 : 306), w = long ? 590 : 472;
    drawCells(g, low, { cx, cy: 486, h: 212, cw: 222, total: w, color: dest });
    if (lowEn) drawTracked(g, lowEn, { ...enStyle, cx, cy: 652, maxW: w });
    drawArrow(g, lowSide, flip ? 869 : 127, 717, len, arrowColor);
  }
}

// 矢印。tip = 先端のx座標。side の向きを指し、長さ len だけ反対側へ伸びる
function drawArrow(g, side, tip, cy, len, col) {
  const d = side === '右' ? -1 : 1;        // 先端から見た軸の向き
  g.fillStyle = col;
  g.beginPath();
  g.moveTo(tip, cy);
  g.lineTo(tip + d * 42, cy - 20);
  g.lineTo(tip + d * 42, cy - 10.5);
  g.lineTo(tip + d * len, cy - 10.5);
  g.lineTo(tip + d * len, cy + 10.5);
  g.lineTo(tip + d * 42, cy + 10.5);
  g.lineTo(tip + d * 42, cy + 20);
  g.closePath();
  g.fill();
}
