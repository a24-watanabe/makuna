'use strict';
// 20系客車の幕（号車・愛称・行先の3つの窓）の配置。共通部分は ../common/roll.js

// 実車の写真（正面に近いもの）を測り、画面比 3840×1100 の座標に合わせた値で書いている。
// 文字の配置は、それぞれの窓の左上を 0,0 とした座標。窓の高さはどれも約 450。
const CAR = [460, 450], NAME = [778, 445], DEST = [1360, 445];

const LAYOUT = {
  defaults: {
    画面比: '3840x1100', 並び: '号車・愛称・行先', 号車サイズ: CAR.join('x'), 愛称サイズ: NAME.join('x'), 行先サイズ: DEST.join('x'),
    号車と愛称の間: '180', 愛称と行先の間: '372', 幕の高さ位置: '647', 仕切り幅: '18',
    Hゴム幅: '70', 角丸: '9999', Hゴム: '中間グレー', 照明: '白熱灯', 汚れ: '中', 停止ずれ: '3', 号車: '1',
  },
  rubbers: ['グレー', '中間グレー', '濃いグレー'],
  keys: { n: ['並び', ['号車・愛称・行先', '行先・愛称・号車']] },
  lights: { 白熱灯 },
  windows,
  sample: `
[設定]
間隔 = 10
[コマ]
愛称 = ゆうづる
愛称英字 = YŪZURU
英字帯 = なし
左行先 = 青森
左行先英字 = AOMORI
右行先 = 上野
右行先英字 = UENO
[コマ]
愛称 = 銀河
愛称英字 = GINGA
左行先 = 東京
左行先英字 = TŌKYŌ
右行先 = 大阪
右行先英字 = ŌSAKA
`,
};

const count = s => [...s].length;
const shown = s => s && s !== 'なし';

// ---------- 3つの窓の位置。設定の「並び」の順に、全体が画面の中央にくるように置く ----------
function windows() {
  const parts = {
    号車: { base: CAR, drawFrame: drawCar, key: f => pick(f, ['号車', '号車色']), lamps: [[0.5, 1]] },
    愛称: { base: NAME, drawFrame: drawName, lamps: [[0.52, 1]],
      key: f => pick(f, ['愛称', '愛称英字', '英字帯', '愛称色', '愛称英字色', '帯', '帯色']) },
    行先: { base: DEST, drawFrame: drawDest, drawFront: drawPost, lamps: [[0.27, 0.82], [0.75, 1]],
      key: f => pick(f, ['左行先', '左行先英字', '右行先', '右行先英字', '全面', '帯', '帯色', '文字色', '行先色', '英字色', '矢印色']) },
  };
  const listed = String(cfg.並び).split(/[・,、\/\s]+/).filter((x, i, a) => parts[x] && a.indexOf(x) === i);
  const order = listed.length ? listed : Object.keys(parts);
  const rubber = num(cfg.Hゴム幅, 70);
  let x = 0;
  const list = order.map((name, i) => {
    const size = parseSize(cfg[name + 'サイズ'], ...parts[name].base);
    if (i) {                               // すき間は、行先のとなりだけ広い
      const gap = [name, order[i - 1]].includes('行先') ? '愛称と行先の間' : '号車と愛称の間';
      x += num(cfg[gap], num(DEF[gap], 0)) + 2 * rubber;
    }
    const w = { name, ...parts[name], size, cx: x + size[0] / 2, cy: num(cfg.幕の高さ位置, 647) };
    x += size[0];
    return w;
  });
  const [screenW] = parseSize(cfg.画面比, 3840, 1100);
  list.forEach(w => { w.cx += (screenW - x) / 2; });
  return list;
}

// この窓に出る内容だけを取り出す（前のコマと同じなら、その幕は送らない）
const pick = (f, names) => JSON.stringify([...names, '背景色', '裏返し', '裏印刷'].map(k => f[k] || ''));

// ---------- 号車：大きな数字と、右下に小さく「号車」 ----------
function drawCar(g, f, { navy }) {
  const no = f.号車 !== undefined ? f.号車 : cfg.号車, col = color(f.号車色, navy);
  if (!shown(no)) return;
  drawTracked(g, no, { cx: count(String(no)) > 1 ? 180 : 192, cy: 252, h: 236, track: 0.04, maxW: 226, ref: '0',
    font: jpFont(), weight: cfg.太さ, color: col });
  drawCells(g, '号車', { cx: 365, cy: 338, h: 62, cw: 44, total: 94, color: col });
}

// ---------- 愛称：赤い文字。英字は赤帯に白抜き（英字帯 = なし なら、帯なしの赤い細字） ----------
function drawName(g, f, { red }) {
  const cx = NAME[0] / 2, col = color(f.愛称色, red);
  if (f.帯 !== undefined) return drawBand(g, f, NAME, '', red);   // 幕の終端。文字は行先の窓に出す
  if (!f.愛称) return;
  const n = count(f.愛称), en = shown(f.愛称英字);
  drawCells(g, f.愛称, { cx, cy: en ? 178 : 222, h: 186, cw: 176, total: n <= 2 ? 495 : n === 3 ? 554 : 620, color: col });
  if (!en) return;
  const band = f.英字帯 !== 'なし';
  if (band) {
    g.fillStyle = color(f.帯色, red);
    g.fillRect(0, 300, NAME[0], NAME[1] - 300);
  }
  drawTracked(g, f.愛称英字, { cx, cy: band ? 366 : 360, h: band ? 66 : 76, track: 0.28, maxW: band ? 530 : 560, font: enFont(),
    weight: band ? 700 : 400, color: color(f.愛称英字色, band ? '#f7f7f4' : col) });
}

// ---------- 行先：左右に1つずつ。文字の下に、外側を向いた矢印 ----------
function drawDest(g, f, { red, navy }) {
  const cx = DEST[0] / 2;
  if (f.帯 !== undefined) return drawBand(g, f, DEST, f.帯, red);
  if (f.全面 !== undefined) {
    drawCells(g, f.全面, { cx, cy: 222, h: 250, cw: 250, total: 900, color: color(f.文字色, navy) });
    return;
  }
  const half = (side, text, en) => {
    const x = cx + side * 315;
    if (text) {
      drawCells(g, text, { cx: x, cy: 163, h: 188, cw: 186, total: count(text) <= 2 ? 470 : 508, color: color(f.行先色, navy) });
      drawArrow(g, cx + side * 32, cx + side * 602, 293, color(f.矢印色, red));
    }
    if (shown(en)) {
      drawTracked(g, en, { cx: x, cy: 372, h: 70, track: 0.32, maxW: 500,
        font: enFont(), weight: 700, color: color(f.英字色, navy) });
    }
  };
  half(-1, f.左行先, f.左行先英字);
  half(1, f.右行先, f.右行先英字);
}

// 矢印。from = 内側の端、to = 外側の先端
function drawArrow(g, from, to, cy, col) {
  const d = Math.sign(to - from);
  g.fillStyle = col;
  g.fillRect(Math.min(from, to - d * 26), cy - 7, Math.abs(to - from) - 26, 14);
  g.beginPath();
  g.moveTo(to, cy);
  g.lineTo(to - d * 34, cy - 19);
  g.lineTo(to - d * 34, cy + 19);
  g.closePath();
  g.fill();
}

// 色帯に白抜き文字（「これ以上巻くな!!」）
function drawBand(g, f, [w, h], text, red) {
  g.fillStyle = color(f.帯色, red);
  g.fillRect(0, h / 2 - 80, w, 160);
  if (text) drawCells(g, text, { cx: w / 2, cy: h / 2, h: 112, cw: 112, total: 1180, color: color(f.文字色, '#f7f7f4') });
}

// 行先の窓の中央にある仕切り（幕ではなく窓に付いているので、幕を送っても動かない）
function drawPost(g) {
  const w = num(cfg.仕切り幅, 18), x = DEST[0] / 2 - w / 2;
  if (w <= 0) return;
  g.save();
  g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 10 * L.s;
  const c = g.createLinearGradient(x, 0, x + w, 0);
  c.addColorStop(0, '#6d6252'); c.addColorStop(0.25, '#b9b09c'); c.addColorStop(0.7, '#a59b86'); c.addColorStop(1, '#5b5144');
  g.fillStyle = c;
  g.fillRect(x, -20, w, DEST[1] + 40);
  g.restore();
}

// ---------- 照明：白熱灯 ----------
// 幕の後ろからではなく、窓の上にある電球が幕を照らす。電球の真下が黄色く明るく、離れるほど茶色っぽく沈む。
// 後ろから光が抜けないので、文字はにじまない
function 白熱灯(u, v, w) {
  const aspect = w.iw / w.ih;              // 横の距離も窓の高さを1として測り、光の輪の形を保つ
  let b = 0.22;                            // 箱の中で反射した光
  for (const [x, power] of w.lamps || [[0.5, 1]]) {
    const dx = (u - x) * aspect, dy = v - 0.1;
    b += power * 0.21 / (dx * dx * 0.9 + dy * dy + 0.13);
  }
  b *= 0.3 + 0.7 * smooth(v / 0.09 + 0.1);   // 上の縁は窓枠の陰
  const t = 1 - Math.exp(-1.3 * b);
  const DARK = [84, 60, 38], MID = [206, 178, 132], LIT = [255, 252, 214];
  const [p, q, k] = t < 0.5 ? [DARK, MID, t * 2] : [MID, LIT, t * 2 - 1];
  return [...p.map((c, i) => c + (q[i] - c) * k), 0];
}
