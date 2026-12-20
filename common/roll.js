'use strict';
// SPDX-License-Identifier: MIT
// Copyright (c) 2026 atsushi YAMAGUCHI
// 方向幕の共通部分：幕送り・照明・Hゴムと車体・音・設定の読み込み・操作。
// 幕の形ごとのフォルダ（roll_wide など）の index.html が、layout.js の次に読み込む。
//
// layout.js が用意するもの
//   LAYOUT.base       … 配置に使う座標の大きさ [幅, 高さ]。幕に収まるよう中央に拡大縮小する
//   LAYOUT.defaults   … 幕サイズ / Hゴム幅 / 角丸 の初期値（ほかの設定の初期値も変えられる）
//   LAYOUT.number     … コマ番号の位置 { cx, cy, h, maxW }。なければ番号を出さない
//   LAYOUT.drawFrame(g, f, { red, navy }) … 1コマ分の文字を base の座標で描く。f はコマの内容
//   LAYOUT.lights     … その形だけの照明 { 名前: 光り方の関数 }。なくてもよい（下の LIGHTS に加わる）
//   LAYOUT.sample     … ファイルを読めないときに表示するデータ
//   LAYOUT.rubbers    … G キーで選べるHゴムの色の名前。なければ全部
//   LAYOUT.keys       … その形だけの切り替えキー { キー: [設定の項目名, [選べる値…]] }
//   LAYOUT.windows()  … 窓が2つ以上あるとき（roll_oval）。窓ごとに次の内容を並べて返す。幕は窓ごとに別々に動く
//       { name, cx, cy, size: [幅, 高さ], base, drawFrame, number,    … 位置と大きさは「画面比」の座標
//         key: f => 文字列,       … コマの中身のうち、この窓に出る内容。前のコマと同じなら幕を送らない
//         drawFront(g),           … 幕の手前に固定で描くもの（base の座標。仕切りなど）
//         lamps: [[位置, 明るさ], …] }  … 電球の左右の位置（照明の関数が使う）
// 描くときは drawCells / drawTracked / drawMark / color など、このファイルの関数を使える。

const SETTINGS_URL = 'settings.txt';   // 共通の設定
// 表示するデータ。index.html?data=ファイル名 で指定し、なければ roll.txt
const DATA_URL = new URLSearchParams(location.search).get('data') || 'roll.txt';
const DEF = {                          // 設定に書かれていないときの値
  設定ファイル: '',
  間隔: '12', 順番: '順送り', 回転速度: '0.5', 停止ずれ: '0', 夜間減光: '', 減光率: '0.4', 音: 'あり',
  画面比: '3840x1100', 幕色: '#f3f1e6', フォント名: '', フォントファイル: '',
  ピクトフォント名: '', ピクトフォントファイル: '',
  太さ: '700', 英字フォント名: 'Century Gothic', 開始: '1',
  赤色: '#cc1f2d', 紺色: '#1b2d6e', 裏印刷の濃さ: '0.25', コマ番号: 'あり',
  Hゴム: 'グレー', 照明: 'ランダム', 照明ムラ: '1', 汚れ: 'なし',
  車体色1: '#0c0c0c', 車体色2: '', 車体色3: '', 分割線1: '', 分割線2: '',
  ...LAYOUT.defaults,                  // 幕サイズ・Hゴム幅・角丸
};
// Hゴムの色。G キーではこの順に切り替わる
const RUBBER = { グレー: '#cbcdce', 中間グレー: '#95989b', 濃いグレー: '#5d6064', 黒: '#26272a' };
const RUBBER_KEYS = LAYOUT.rubbers || Object.keys(RUBBER);
const RUBBER_ALIAS = { 灰: 'グレー', 灰色: 'グレー', 黒色: '黒' };
let rubberManual = '';                 // Gキーで選んだもの
const rubberName = () => rubberManual || RUBBER_ALIAS[cfg.Hゴム] || cfg.Hゴム;
// Hゴムとガラスの間のサビ汚れ。[縁からの広がり（幕の高さに対する割合）, 濃さ]
const DIRT = { なし: null, 弱: [0.04, 0.55], 中: [0.07, 0.75], 強: [0.12, 0.9] };
// 設定の値を順に切り替えるキー。選んだ値は、設定ファイルを読み直しても優先する
const CYCLE = { s: ['汚れ', Object.keys(DIRT)], ...LAYOUT.keys };
const cycleManual = {};
// 種別の英字の初期値。設定の「特急英字 = …」、コマの「種別英字 = …」の順に優先される
const SUB_EN = { 特急: 'LTD.EXP.', 寝台特急: 'LTD.EXP.', 急行: 'EXP.', 快速: 'RAPID' };

document.body.innerHTML = '<canvas id="c"></canvas><div id="help"></div><div id="toast"></div>';
const cv = document.getElementById('c');
const ctx = cv.getContext('2d');
const helpEl = document.getElementById('help');
const toastEl = document.getElementById('toast');

let cfg = { ...DEF };
let frames = [];          // 定義されたコマ
let srcText = '', source = '', fileHandles = [], settingsText = null, lastError = '';
let L = null;             // レイアウト（画面全体の倍率）
// 窓と、その中の幕。位置と大きさのほか、次のものを持つ
//   film = 幕に収録するコマの番号、map = コマ番号→幕の上での順番、canvases = 描画済みのコマ画像
//   pos = 今の位置、cur = 行き先、vel = 速さ、anim = 送っている途中の動き
let wins = [];
let filmPattern = null, bodyCanvas = null;
let cur = 0;
let autoTimer = null, autoOn = true, bounceDir = 1;
let dimManual = false, soundOn = true, helpOn = false, dirty = true, started = false;

const num = (v, d) => { const n = parseFloat(v); return Number.isFinite(n) ? n : d; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// 色の指定。「#1d4a7d」のほか「29,74,125」のようなRGB値も使える。不正なら def
function color(v, def) {
  if (!v) return def;
  const m = String(v).match(/^(\d{1,3})\s*[,、]\s*(\d{1,3})\s*[,、]\s*(\d{1,3})$/);
  const c = m ? `rgb(${m[1]},${m[2]},${m[3]})` : v;
  return CSS.supports('color', c) ? c : def;
}
function parseSize(v, dw, dh) {
  const [w, h] = String(v).split(/[x×:＊*]/).map(Number);
  return [w > 0 ? w : dw, h > 0 ? h : dh];
}

// ---------- 定義ファイルの解析 ----------
function parse(text) {
  const c = { ...DEF }, fr = [];
  let sec = null;
  for (const raw of text.replace(/^﻿/, '').split(/\r?\n/)) {
    const line = raw.replace(/\s+[;；].*$/, '').trim();
    if (!line || /^[;；#]/.test(line)) continue;
    let m = line.match(/^[\[［](.+)[\]］]$/);
    if (m) {
      if (m[1].trim() === '設定') sec = 'cfg';
      else { sec = {}; fr.push(sec); }
      continue;
    }
    m = line.match(/^([^=＝]+)[=＝](.*)$/);
    if (!m) continue;
    const k = m[1].trim(), v = m[2].trim().replace(/\\n/g, '\n');
    if (sec === 'cfg') { if (v !== '') c[k] = v; }
    else if (sec) sec[k] = v;
  }
  return { c, fr };
}

// ---------- レイアウト ----------
function computeLayout() {
  const dpr = window.devicePixelRatio || 1;
  cv.width = Math.round(innerWidth * dpr);
  cv.height = Math.round(innerHeight * dpr);
  const [baseW, baseH] = parseSize(cfg.画面比, 3840, 1100);
  const s = Math.min(cv.width / baseW, cv.height / baseH);
  L = { s, x0: (cv.width - baseW * s) / 2, y0: (cv.height - baseH * s) / 2 };
  L.rubber = rubberName() === 'なし' ? 0 : Math.max(0, num(cfg.Hゴム幅, num(DEF.Hゴム幅, 0))) * s;
  const defs = LAYOUT.windows ? LAYOUT.windows() : [{
    name: '幕', cx: baseW / 2, cy: baseH / 2, size: parseSize(cfg.幕サイズ, ...parseSize(DEF.幕サイズ)),
    base: LAYOUT.base, drawFrame: LAYOUT.drawFrame, number: LAYOUT.number,
  }];
  // 作り直しても幕の動きは引き継ぐ
  wins = defs.map(d => {
    const w = wins.find(o => o.name === d.name) || { pos: 0, cur: 0, lastPos: 0, lastCell: 0, vel: 0, anim: null };
    w.iw = Math.max(1, Math.round(d.size[0] * s));
    w.ih = Math.max(1, Math.round(d.size[1] * s));
    w.ix = Math.round(L.x0 + d.cx * s - w.iw / 2);
    w.iy = Math.round(L.y0 + d.cy * s - w.ih / 2);
    w.radius = clamp(num(cfg.角丸, num(DEF.角丸, 0)) * s, 0, Math.min(w.iw, w.ih) / 2);
    w.gap = Math.round(w.ih * 0.16);   // コマ間の余白（フィルムの継ぎ目部分）
    w.pitch = w.ih + w.gap;
    return Object.assign(w, d);
  });
}

// 幕に収録するコマを決める。この窓に出る内容が前のコマと同じなら、1つにまとめる
function buildFilm(w) {
  w.film = []; w.map = [];
  let last;
  frames.forEach((f, i) => {
    const k = w.key ? w.key(f) : i;
    if (!i || k !== last) w.film.push(i);
    last = k;
    w.map.push(w.film.length - 1);
  });
  w.canvases = w.film.map(i => renderFrame(w, frames[i], i));
}

function fileFamily(file) {
  return file && fontFamilies[file] ? fontFamilies[file] : '';
}
function jpFont() {
  const list = [];
  if (fileFamily(cfg.フォントファイル)) list.push(fileFamily(cfg.フォントファイル));
  if (cfg.フォント名) list.push(`"${cfg.フォント名}"`);
  list.push('"BIZ UDPGothic"', '"Yu Gothic"', '"Meiryo"', 'sans-serif');
  return list.join(',');
}
function enFont() {
  return `"${cfg.英字フォント名}", Arial, Helvetica, sans-serif`;
}
// その名前のフォントがインストールされているか。document.fonts.check() は存在しない名前でも
// true を返すので、代替フォントだけのときと字形の寸法が変わるかどうかで調べる
function hasFont(name) {
  const g = document.createElement('canvas').getContext('2d');
  const size = (font, ch) => {
    g.font = `100px ${font}`;
    const m = g.measureText(ch);
    return [m.width, m.actualBoundingBoxLeft, m.actualBoundingBoxRight, m.actualBoundingBoxAscent, m.actualBoundingBoxDescent].join();
  };
  return ['serif', 'sans-serif', 'monospace'].every(base =>
    ['ブ', 'L'].some(ch => size(`"${name}", ${base}`, ch) !== size(base, ch)));
}
// 寝台などのマーク用（ピクト）フォント。使えなければ空文字
function pictFont() {
  const list = [];
  if (fileFamily(cfg.ピクトフォントファイル)) list.push(fileFamily(cfg.ピクトフォントファイル));
  if (cfg.ピクトフォント名 && hasFont(cfg.ピクトフォント名)) list.push(`"${cfg.ピクトフォント名}"`);
  return list.join(',');
}

// フォントファイルを読み込む（ファイルごとに別名で登録）
const fontFamilies = {};
async function loadFontFile(file) {
  if (!file || fontFamilies[file]) return;
  const family = 'RollFont' + Object.keys(fontFamilies).length;
  try {
    const ff = new FontFace(family, `url("${encodeURI(file)}")`);
    await ff.load();
    document.fonts.add(ff);
    fontFamilies[file] = family;
  } catch (e) {
    toast('フォントファイルを読み込めません: ' + file, 6000);
  }
}

async function loadFonts() {
  await loadFontFile(cfg.フォントファイル);
  await loadFontFile(cfg.ピクトフォントファイル);
  try {
    await document.fonts.load(`${cfg.太さ} 100px ${jpFont()}`, '特急雷鳥大阪回送');
    await document.fonts.load(`400 100px ${enFont()}`, 'Limited');
  } catch (e) { /* 失敗しても代替フォントで描く */ }
}

// ---------- 文字の描画 ----------
// 基準の文字（漢字は「国」、英字は「H」）の字面を em 単位で測る
function refBox(g, font, weight, ch) {
  g.font = `${weight} 200px ${font}`;
  const m = g.measureText(ch);
  const a = m.actualBoundingBoxAscent / 200, d = m.actualBoundingBoxDescent / 200;
  return { a, d, h: (a + d) || 0.9, w: (m.actualBoundingBoxLeft + m.actualBoundingBoxRight) / 200 || 0.9 };
}

// 和文を「幅 total に均等割り」で描く。cw = 1文字の字面の幅、h = 字面の高さ
// 字数が多くて入らないときは、実物の幕と同じく高さを保ったまま字を細くする
function drawCells(g, text, o) {
  const font = jpFont(), weight = cfg.太さ;
  const lines = String(text).split('\n');
  const lh = o.h / (lines.length + (lines.length - 1) * 0.12);
  const ref = refBox(g, font, weight, '国');
  const em = lh / ref.h;
  g.font = `${weight} ${em}px ${font}`;
  g.fillStyle = o.color;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  lines.forEach((ln, i) => {
    const chars = ln.match(/[!！]{2}|./gu) || [], n = chars.length, minGap = 0.05;   // 「!!」は1文字分に収める
    let cw = o.cw * (lines.length > 1 ? lh / o.h : 1);
    let pitch = n > 1 ? (o.total - cw) / (n - 1) : 0;
    if (n > 1 && pitch < cw * (1 + minGap)) {
      cw = o.total / (n + (n - 1) * minGap);
      pitch = cw * (1 + minGap);
    }
    const cy = o.cy - o.h / 2 + lh * (0.5 + i * 1.12);
    const x0 = o.cx - pitch * (n - 1) / 2;
    chars.forEach((ch, k) => {
      g.save();
      g.translate(x0 + pitch * k, cy + (ref.a - ref.d) / 2 * em);
      g.scale(cw / (ref.w * em), 1);
      g.fillText(ch.length > 1 ? ch.replace(/！/g, '!') : ch, 0, 0);
      g.restore();
    });
  });
}

// 字送りで並べる（英字・経由）。h = 基準文字の高さ、track = 字間(em)、maxW を超えたら字間→字幅の順に詰める
function drawTracked(g, text, o) {
  const ref = refBox(g, o.font, o.weight, o.ref || 'H');
  const em = o.h / ref.h;
  g.font = `${o.weight} ${em}px ${o.font}`;
  g.fillStyle = o.color;
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  const chars = [...String(text).replace(/\s+/g, ' ')], gaps = Math.max(1, chars.length - 1);
  const ws = chars.map(ch => g.measureText(ch).width + (ch === ' ' ? (o.word || 0) * em : 0));
  const sum = ws.reduce((a, b) => a + b, 0);
  let sx = o.sx || 1;
  const track = clamp((o.maxW / sx - sum) / gaps, 0.02 * em, (o.track || 0) * em);
  const tw = sum + track * (chars.length - 1);
  sx = Math.min(sx, o.maxW / tw);
  g.save();
  g.translate(o.cx, o.cy + (ref.a - ref.d) / 2 * em);
  g.scale(sx, 1);
  let x = -tw / 2;
  chars.forEach((ch, k) => { g.fillText(ch, x, 0); x += ws[k] + track; });
  g.restore();
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

// ---------- 1コマ分を描く ----------
// L特急マーク（縦長の細い角丸の枠と、一定の太さのL）。高さ s で描き、使った幅を返す。
// 比率は485系の幕の写真から測ったもの。枠の高さを1とした座標で書く
function drawLMark(g, x, y, s, col) {
  const w = 0.79, t = 0.03;            // 枠の幅と線の太さ
  g.save();
  g.translate(x, y);
  g.scale(s, s);
  g.strokeStyle = g.fillStyle = col;
  g.lineWidth = t;
  roundRect(g, t / 2, t / 2, w - t, 1 - t, 0.065);
  g.stroke();
  g.beginPath();
  g.moveTo(0.69, 0.09);                // 右上から、外側の縁を左下へ
  g.bezierCurveTo(0.45, 0.095, 0.288, 0.25, 0.288, 0.47);
  g.bezierCurveTo(0.288, 0.66, 0.215, 0.755, 0.088, 0.808);
  g.lineTo(0.088, 0.898);              // 下の横線
  g.lineTo(0.69, 0.898);
  g.lineTo(0.69, 0.778);
  g.lineTo(0.288, 0.778);              // 内側の角から、内側の縁を右上へ戻る
  g.bezierCurveTo(0.355, 0.71, 0.392, 0.60, 0.392, 0.47);
  g.bezierCurveTo(0.392, 0.31, 0.51, 0.203, 0.69, 0.198);
  g.closePath();
  g.fill();
  g.restore();
  return w * s;
}

// マーク名 → ピクトフォントの文字（国鉄っぽいフォント（ピクト）の割り当て）。Ｌ だけはフォントを使わず自前で描く
const MARKS = { L: 'Ｌ', Ｌ: 'Ｌ', エル特急: 'Ｌ', 寝台: 'ブ', 寝台白抜き: 'ぶ', 流れ星: 'ブ' };

const isLMark = name => (MARKS[name] || name) === 'Ｌ';

// 高さ s の枠にマークを左寄せで描き、使った幅を返す。フォントがなくて描けないマークは省いて 0 を返す
function drawMark(g, name, x, cy, s, col) {
  if (isLMark(name)) return drawLMark(g, x, cy - s / 2, s, col);
  const ch = MARKS[name] || name;
  const pf = pictFont();
  if (pf) {
    g.textAlign = 'left';                 // 寸法は左寄せで測る
    g.textBaseline = 'alphabetic';
    g.font = `400 ${s}px ${pf}`;
    let m = g.measureText(ch);
    let w = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
    let h = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
    if (w > 0 && h > 0) {
      const size = s * s / h;             // 字形の高さを s に合わせる
      g.font = `400 ${size}px ${pf}`;
      m = g.measureText(ch);
      w = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
      h = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
      g.fillStyle = col;
      g.fillText(ch, x + m.actualBoundingBoxLeft, cy - h / 2 + m.actualBoundingBoxAscent);
      return w;
    }
  }
  return 0;
}

// 幕の地・向き・コマ番号・質感はここで共通に描き、文字の配置は各フォルダの layout.js に任せる
function renderFrame(w, f, idx) {
  const W = w.iw, H = w.ih, [BW, BH] = w.base;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = color(f.背景色, color(cfg.幕色, DEF.幕色));
  g.fillRect(0, 0, W, H);
  const red = color(cfg.赤色, DEF.赤色), navy = color(cfg.紺色, DEF.紺色);

  g.save();
  const k = Math.min(W / BW, H / BH);
  g.translate((W - BW * k) / 2, (H - BH * k) / 2);
  g.scale(k, k);

  // 裏印刷 = 幕の裏面への印刷。表からは左右反転で、幕を透かして薄く見える。
  // 帯と白抜き文字が重なっても均一に薄くなるよう、別の画像に描いてから重ねる
  const back = f.裏印刷 === 'あり';
  const mirror = f.裏返し !== undefined ? f.裏返し === 'あり' : back;   // 裏から読む向きの印刷
  const layer = back ? document.createElement('canvas') : c;
  const p = back ? layer.getContext('2d') : g;
  if (back) { layer.width = W; layer.height = H; p.setTransform(g.getTransform()); }
  p.save();
  if (mirror) { p.translate(BW, 0); p.scale(-1, 1); }
  w.drawFrame(p, f, { red, navy });
  p.restore();
  if (back) {
    g.save();
    g.resetTransform();
    g.globalAlpha = clamp(num(cfg.裏印刷の濃さ, 0.25), 0, 1);
    g.drawImage(layer, 0, 0);
    g.restore();
  }
  // 端の小さなコマ番号
  if (cfg.コマ番号 !== 'なし' && w.number) {
    drawTracked(g, String(idx + 1), { ...w.number, track: 0.05,
      font: 'Arial, sans-serif', weight: 400, color: 'rgba(60,60,60,.55)' });
  }
  g.restore();
  // フィルムの質感
  g.globalAlpha = 0.05;
  g.fillStyle = filmPattern;
  g.fillRect(0, 0, W, H);
  g.globalAlpha = 1;
  return c;
}

// ---------- 内蔵灯の光り方 ----------
// 画像は持たず、幕の中の位置 (u, v)（左上 0,0 〜 右下 1,1）から光の色を計算する。3つ目の引数は窓。
// 戻り値は [R, G, B, にじみ]。色は幕に乗算し、にじみは文字まで白っぽくする割合
const bell = (x, c, w) => Math.exp(-(((x - c) / w) ** 2));
const smooth = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };

// 実車の蛍光灯。横長の中央が平らに明るく、上下と左右の端へ落ちる（幕参考の写真を測った値）
//   lit / edge = 明るい所と端の色、左右上下 = [端で落ちる割合, 落ち始める幅]、c = 明るさの中心の高さ、
//   gain = 光の強さ（1を超えるほど、中央の明るい範囲が広がる）
function tube({ lit, edge, left, right, vert, c, gain, bleed }) {
  const side = (d, [depth, w]) => d < w ? 1 - depth * (1 - d / w) ** 2 : 1;
  return (u, v) => {
    const dv = v < c ? (c - v) / c : (v - c) / (1 - c);
    const b = side(u, left) * side(1 - u, right) * (1 - vert * dv ** 2.2) * gain;
    const t = 1 - Math.exp(-((Math.max(0, b - 0.3) / 0.42) ** 2));   // 明るい側はなだらかに飽和させる
    return [...lit.map((x, k) => edge[k] + (x - edge[k]) * t), bleed * smooth(t)];
  };
}
const LIGHTS = {
  白: tube({ lit: [255, 255, 255], edge: [150, 153, 162], left: [0.28, 0.2], right: [0.5, 0.24], vert: 0.36, c: 0.54, gain: 1.15, bleed: 0.11 }),
  濃淡: tube({ lit: [255, 255, 255], edge: [128, 131, 137], left: [0.34, 0.24], right: [0.52, 0.27], vert: 0.4, c: 0.55, gain: 1.15, bleed: 0.08 }),
  黄: tube({ lit: [243, 240, 203], edge: [124, 128, 124], left: [0.36, 0.28], right: [0.52, 0.42], vert: 0.38, c: 0.52, gain: 1.05, bleed: 0.03 }),
  // おもちゃのように左右からLEDで照らす
  LED: (u, v) => {
    const DARK = [132, 163, 184], MID = [203, 234, 250], LIT = [255, 255, 255];
    const fall = (1 - 0.72 * smooth((v - 0.78) / 0.22)) * (1 - 0.22 * smooth((0.14 - v) / 0.14));
    const lamp = 0.5 + 0.52 * bell(u, 0.08, 0.27) + 0.5 * bell(u, 0.98, 0.25) + 0.07 * bell(v, 0.5, 0.25);
    const b = clamp(lamp * fall, 0, 1);
    const [p, q, t] = b < 0.5 ? [DARK, MID, b * 2] : [MID, LIT, b * 2 - 1];
    return [...p.map((x, k) => x + (q[k] - x) * t), 0.04 + 0.28 * smooth((b - 0.55) / 0.45)];
  },
  ...LAYOUT.lights,                    // 幕の形ごとの照明
};
const lightSeed = Math.random();        // 起動ごとに1回だけ引く（設定の保存などでは変わらない）
let lightManual = '';                   // Lキーで選んだもの
function lightName() {
  if (lightManual) return lightManual;
  const listed = String(cfg.照明).split(/[,、\/\s]+/).filter(x => LIGHTS[x]);   // 「白, 黄」のように候補を絞れる
  const list = listed.length ? listed : ['白', '濃淡', '黄'];
  return list[Math.floor(lightSeed * list.length)];
}

function buildAssets() {
  // 微細なノイズ（フィルムのざらつき）
  const n = document.createElement('canvas');
  n.width = n.height = 256;
  const ng = n.getContext('2d');
  const img = ng.createImageData(256, 256);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 110 + Math.random() * 120;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
  }
  ng.putImageData(img, 0, 0);
  filmPattern = ctx.createPattern(n, 'repeat');
}

// 窓ごとの、幕の手前に重ねるもの（front = 仕切りとサビ、overlay と glow = 光）
function buildWindow(w) {
  w.front = document.createElement('canvas');
  w.front.width = w.iw; w.front.height = w.ih;
  const fg = w.front.getContext('2d');
  if (w.drawFront) {
    fg.save();
    fg.scale(w.iw / w.base[0], w.ih / w.base[1]);
    w.drawFront(fg);
    fg.restore();
  }
  drawDirt(fg, w);

  // 内蔵灯の照りムラ
  // overlay = 乗算する光の色、glow = 明るい所で文字まで白っぽくにじむ分
  const light = LIGHTS[lightName()];
  const strength = clamp(num(cfg.照明ムラ, 1), 0, 1.5);
  const lw = 330, lh = 100;              // なだらかな変化なので小さく計算して拡大する
  const mapC = document.createElement('canvas'), glowC = document.createElement('canvas');
  mapC.width = glowC.width = lw; mapC.height = glowC.height = lh;
  const mg = mapC.getContext('2d'), gg = glowC.getContext('2d');
  const mi = mg.createImageData(lw, lh), gi = gg.createImageData(lw, lh);
  for (let y = 0; y < lh; y++) {
    for (let x = 0; x < lw; x++) {
      const l = light((x + 0.5) / lw, (y + 0.5) / lh, w), i = (y * lw + x) * 4;
      for (let k = 0; k < 3; k++) {
        mi.data[i + k] = 255 - (255 - l[k]) * strength;
        gi.data[i + k] = 255;
      }
      mi.data[i + 3] = 255;
      gi.data[i + 3] = 255 * l[3] * Math.min(1, strength);
    }
  }
  mg.putImageData(mi, 0, 0); gg.putImageData(gi, 0, 0);
  const enlarge = src => {
    const o = document.createElement('canvas');
    o.width = w.iw; o.height = w.ih;
    const g = o.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, w.iw, w.ih);
    return o;
  };
  w.overlay = enlarge(mapC);
  w.glow = enlarge(glowC);

  // Hゴムの縁が幕に落とす影（四隅の丸みに沿わせる。上側を濃く）
  const eg = w.glow.getContext('2d');
  eg.shadowColor = 'rgba(0,0,0,.65)';
  eg.shadowBlur = 24 * L.s;
  eg.shadowOffsetY = 7 * L.s;
  roundRect(eg, 0, 0, w.iw, w.ih, w.radius);
  eg.rect(-200, -200, w.iw + 400, w.ih + 400);
  eg.fillStyle = '#000';
  eg.fill('evenodd');
}

// ---------- Hゴムとガラスの間のサビ汚れ ----------
// なめらかに変わる乱数（0〜1）。同じ位置ならいつも同じ値なので、汚れの形は起動や切り替えで変わらない
function noise(x, y, seed) {
  const at = (i, j) => {
    let h = Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(seed, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1103515245);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const i = Math.floor(x), j = Math.floor(y), u = smooth(x - i), v = smooth(y - j);
  const a = at(i, j), b = at(i, j + 1);
  return (a + (at(i + 1, j) - a) * u) * (1 - v) + (b + (at(i + 1, j + 1) - b) * u) * v;
}

// 縁に沿って茶色くにじませる。幅は場所ごとに変え、水がたまる下側と左右の丸みを広めにする
function drawDirt(g, w) {
  const level = DIRT[cfg.汚れ];
  if (!level) return;
  const [spread, strength] = level, seed = [...w.name].reduce((a, c) => a * 31 + c.codePointAt(0) | 0, 7);
  const dh = Math.min(300, w.ih), dw = Math.round(w.iw * dh / w.ih);
  const c = document.createElement('canvas');
  c.width = dw; c.height = dh;
  const cg = c.getContext('2d'), img = cg.createImageData(dw, dh);
  const hw = dw / dh / 2, r = w.radius / w.ih;   // 高さを1とした、半分の幅と角の丸み
  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++) {
      const X = (x + 0.5) / dh, Y = (y + 0.5) / dh;
      const qx = Math.abs(X - hw) - hw + r, qy = Math.abs(Y - 0.5) - 0.5 + r;
      const d = r - Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - Math.min(Math.max(qx, qy), 0);   // 縁からの距離
      const side = clamp(qx / (r || 1), 0, 1), low = smooth((Y - 0.45) / 0.5);
      const patch = 0.8 * noise(X * 2.4, Y * 2.4, seed) + 0.2 * noise(X * 8, Y * 8, seed + 1);
      const reach = spread * (0.3 + 1.2 * smooth((patch - 0.25) / 0.55) + 0.45 * side + 0.3 * low);
      const t = d / reach + 0.16 * (noise(X * 30, Y * 30, seed + 2) - 0.5);
      const a = 1 - smooth(t / 1.25);
      const stain = 0.07 * smooth((noise(X * 4, Y * 4, seed + 3) - 0.35) / 0.5);   // 幕全体のうっすらした黄ばみ
      const i = (y * dw + x) * 4, mix = clamp(t, 0, 1);      // 縁ほど黒っぽく、内側ほど赤茶色
      img.data[i] = 84 + 78 * mix; img.data[i + 1] = 46 + 54 * mix; img.data[i + 2] = 20 + 30 * mix;
      img.data[i + 3] = 255 * strength * Math.max(a * (0.7 + 0.3 * patch), stain);
    }
  }
  cg.putImageData(img, 0, 0);
  g.imageSmoothingQuality = 'high';
  g.drawImage(c, 0, 0, w.iw, w.ih);
}

// 車体（最大3色の塗り分け）とHゴムを描いておく
function buildBody() {
  const W = cv.width, H = cv.height;
  bodyCanvas = document.createElement('canvas');
  bodyCanvas.width = W; bodyCanvas.height = H;
  const g = bodyCanvas.getContext('2d');
  const c1 = color(cfg.車体色1, DEF.車体色1), c2 = color(cfg.車体色2, c1), c3 = color(cfg.車体色3, c1);
  // 分割線は画面の上端からの位置（%）。2本なら 色1/色2/色3、1本なら 色1/色2、なければ色1のみ
  const cut = [cfg.分割線1, cfg.分割線2].map(v => parseFloat(v)).filter(Number.isFinite)
    .map(v => Math.round(H * clamp(v, 0, 100) / 100)).sort((a, b) => a - b);
  g.fillStyle = c1; g.fillRect(0, 0, W, H);
  if (cut.length) { g.fillStyle = c2; g.fillRect(0, cut[0], W, H - cut[0]); }
  if (cut.length > 1) { g.fillStyle = c3; g.fillRect(0, cut[1], W, H - cut[1]); }
  if (L.rubber > 0) wins.forEach(w => drawRubber(g, w, L.rubber));
}

function drawRubber(g, w, r) {
  const ring = d => roundRect(g, w.ix - d, w.iy - d, w.iw + 2 * d, w.ih + 2 * d, w.radius + d);
  g.save();
  g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = r * 0.35;
  g.fillStyle = color(RUBBER[rubberName()] || rubberName(), RUBBER.グレー);
  ring(r); g.fill();
  g.restore();
  // ゴムの断面：丸く盛り上がり、内寄りに細い溝が1本入る（x=0 が幕側、1 が車体側）
  const steps = Math.max(8, Math.ceil(r));
  g.lineWidth = r / steps * 1.6;
  for (let i = 0; i < steps; i++) {
    const x = (i + 0.5) / steps;
    let v = 0.2 * Math.sin(Math.PI * x) - 0.07;
    v -= 0.4 * Math.max(0, 1 - x / 0.14) + 0.28 * Math.max(0, (x - 0.9) / 0.1);
    v -= 0.26 * Math.exp(-(((x - 0.36) / 0.028) ** 2));
    v += 0.12 * Math.exp(-(((x - 0.43) / 0.035) ** 2));
    g.strokeStyle = v < 0 ? `rgba(0,0,0,${-v})` : `rgba(255,255,255,${v})`;
    ring(r * x); g.stroke();
  }
  // 上から光が当たっている感じ
  const sh = g.createLinearGradient(0, w.iy - r, 0, w.iy + w.ih + r);
  sh.addColorStop(0, 'rgba(255,255,255,.14)'); sh.addColorStop(0.3, 'rgba(255,255,255,0)');
  sh.addColorStop(0.7, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,.18)');
  g.fillStyle = sh;
  ring(r); g.fill();
}

function rebuild() {
  computeLayout();
  buildAssets();
  buildBody();
  wins.forEach(w => { buildWindow(w); buildFilm(w); });
  dirty = true;
}

// ---------- 描画 ----------
function drawRoll(w, p, jx) {
  const top = p * w.pitch;
  ctx.fillStyle = color(cfg.幕色, DEF.幕色);
  ctx.fillRect(w.ix, w.iy, w.iw, w.ih);
  const i0 = Math.floor(top / w.pitch) - 1, i1 = Math.ceil((top + w.ih) / w.pitch);
  const seamH = Math.max(1, Math.round(4 * L.s));
  for (let i = i0; i <= i1; i++) {
    const y = w.iy + i * w.pitch - top;
    if (i >= 0 && i < w.canvases.length) ctx.drawImage(w.canvases[i], w.ix + jx, y);
    if (i >= -1 && i < w.canvases.length) {
      // コマとコマの継ぎ目
      const sy = y + w.ih + w.gap / 2;
      ctx.fillStyle = 'rgba(90,80,60,0.28)';
      ctx.fillRect(w.ix, sy - seamH / 2, w.iw, seamH);
      ctx.fillStyle = 'rgba(0,0,0,0.04)';
      ctx.fillRect(w.ix, y + w.ih, w.iw, w.gap);
    }
  }
}

function isNight() {
  const m = String(cfg.夜間減光 || '').match(/(\d{1,2}):(\d{2})\s*[-~〜]\s*(\d{1,2}):(\d{2})/);
  if (!m) return false;
  const d = new Date(), t = d.getHours() * 60 + d.getMinutes();
  const a = +m[1] * 60 + +m[2], b = +m[3] * 60 + +m[4];
  return a <= b ? (t >= a && t < b) : (t >= a || t < b);
}

function draw() {
  if (!L || !bodyCanvas) return;
  ctx.drawImage(bodyCanvas, 0, 0);
  wins.forEach(drawWindow);

  // 夜間の減光は車体も含めた画面全体にかける
  const dim = (dimManual || isNight()) ? clamp(num(cfg.減光率, 0.4), 0, 0.95) : 0;
  if (dim > 0) {
    ctx.fillStyle = `rgba(0,0,0,${dim})`;
    ctx.fillRect(0, 0, cv.width, cv.height);
  }
}

function drawWindow(w) {
  ctx.save();
  roundRect(ctx, w.ix, w.iy, w.iw, w.ih, w.radius); ctx.clip();

  const speed = Math.abs(w.vel);
  const jx = speed > 0.5 ? Math.sin(performance.now() / 23) * Math.min(1, speed / 8) * 3 * L.s : 0;
  // 高速時は縦方向にブレを重ねる（モーションブラー）
  const movePx = speed * w.pitch / 60;
  // ゆっくり送るときは文字が二重に見えるので重ねない
  const n = speed < 1.5 ? 1 : clamp(Math.round(movePx / (5 * Math.max(L.s, 0.25))), 1, 12);
  for (let k = 0; k < n; k++) {
    ctx.globalAlpha = 1 / (k + 1);
    drawRoll(w, w.pos - (w.vel / 60) * (k / n), jx);
  }
  ctx.globalAlpha = 1;
  ctx.drawImage(w.front, w.ix, w.iy);

  ctx.globalCompositeOperation = 'multiply';
  ctx.drawImage(w.overlay, w.ix, w.iy);
  ctx.globalCompositeOperation = 'source-over';

  ctx.drawImage(w.glow, w.ix, w.iy);
  ctx.restore();
}

// ---------- 幕の動き ----------
// 初速 v0 から加速→一定速→減速して、距離 D でちょうど止まる動き（D は v0 から止まれる距離以上）
function travel(D, v0, vmax, a) {
  const vp = Math.min(vmax, Math.sqrt(a * D + v0 * v0 / 2));
  const a1 = vp >= v0 ? a : -a;
  const t1 = (vp - v0) / a1, d1 = (v0 + vp) / 2 * t1, t3 = vp / a;
  const t2 = Math.max(0, (D - d1 - vp * t3 / 2) / vp), T = t1 + t2 + t3;
  return {
    T, f: t => {
      if (t <= 0) return 0;
      if (t >= T) return D;
      if (t < t1) return v0 * t + 0.5 * a1 * t * t;
      if (t < t1 + t2) return d1 + vp * (t - t1);
      const r = T - t; return D - 0.5 * a * r * r;
    }
  };
}
const easeInOut = t => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

// 1秒あたりに送るコマ数。0以下や数字以外は既定値にする
function rollSpeed() { const v = num(cfg.回転速度, 0.5); return v > 0 ? v : 0.5; }

const OVER = 0.045;                     // 行き過ぎる量（コマ）

// 止まる位置のずれ（コマ）。設定の「停止ずれ」は幕の高さに対する%の最大値。小さいずれほど出やすい
function stopShift(w) {
  const max = clamp(num(cfg.停止ずれ, 0), 0, 10) / 100;
  return (Math.random() - Math.random()) * max * w.ih / w.pitch;
}

const moving = () => wins.some(w => w.anim);

function goTo(j) {
  if (!frames.length) return;
  j = clamp(j, 0, frames.length - 1);
  if (j === cur) {                      // もうそこにいるか、向かっている
    if (!moving()) scheduleAuto();
    return;
  }
  cur = j;
  alignRolls();
  updateHelp();
}

// 今のコマに合うところまで、それぞれの幕を送る。内容が同じ幕は動かない
function alignRolls() {
  clearTimeout(autoTimer);
  const was = moving();
  wins.forEach(w => rollTo(w, w.map[cur]));
  if (!moving()) scheduleAuto();
  else if (!was) playStart();
}

// 送っている途中に呼ばれても止まらないよう、今の速さを引き継いで行き先だけ変える
function rollTo(w, j) {
  if (j === w.cur) return;
  w.cur = j;
  const to = j + stopShift(w);          // 実際に止まる位置

  const vmax = rollSpeed(), a = vmax / 0.35;
  const t0 = w.anim ? w.anim.at : performance.now();
  const from = w.pos, v0 = w.anim ? animVelocity(w.anim) : 0;
  const stop = from + v0 * Math.abs(v0) / (2 * a);   // 今すぐブレーキをかけたときに止まる位置
  const phases = [];
  const brake = () => {
    const T = Math.abs(v0) / a, s = Math.sign(v0);
    if (T > 0) phases.push({ T, f: t => from + v0 * t - 0.5 * s * a * t * t });
  };
  let end;                              // 行き過ぎて止まる位置
  if (Math.abs(stop - to) <= OVER + 1e-6) {
    brake(); end = stop;
  } else {
    const s = Math.sign(to - stop);
    end = to + OVER * s;
    const direct = v0 * s >= 0;         // 同じ向きならそのまま、逆向きなら止まってから折り返す
    if (!direct) brake();
    const p0 = direct ? from : stop;
    const tr = travel(Math.abs(end - p0), direct ? Math.abs(v0) : 0, vmax, a);
    phases.push({ T: tr.T, f: t => p0 + s * tr.f(t) });
  }
  phases.push({ T: 0.18, f: () => end });
  phases.push({ T: 0.4, f: t => end + (to - end) * easeInOut(t / 0.4) });
  w.anim = { phases, to, k: 0, t0, at: t0 };
}

// 今の送りの速さ（コマ/秒、向きつき）
function animVelocity(anim) {
  const ph = anim.phases[anim.k], h = 1e-4;
  const t = clamp((anim.at - anim.t0) / 1000, h, Math.max(h, ph.T - h));
  return (ph.f(t + h) - ph.f(t - h)) / (2 * h);
}

function step(w, now) {
  const anim = w.anim;
  if (!anim) return;
  anim.at = now;                        // pos を計算した時刻
  let ph = anim.phases[anim.k];
  let t = (now - anim.t0) / 1000;
  while (t >= ph.T) {
    anim.t0 += ph.T * 1000;
    t -= ph.T;
    anim.k++;
    if (anim.k >= anim.phases.length) {
      w.pos = anim.to; w.anim = null; playStop();
      if (!moving()) scheduleAuto();    // 全部の幕が止まってから、次までの時間を数える
      return;
    }
    ph = anim.phases[anim.k];
  }
  w.pos = ph.f(t);
}

function nextIndex(dir = 1) {
  const n = frames.length;
  if (n < 2) return cur;
  if (dir < 0) return (cur - 1 + n) % n;
  switch (cfg.順番) {
    case 'ランダム': { let j; do { j = Math.floor(Math.random() * n); } while (j === cur); return j; }
    case '往復':
      if (cur + bounceDir < 0 || cur + bounceDir >= n) bounceDir = -bounceDir;
      return cur + bounceDir;
    default: return (cur + 1) % n;
  }
}

function scheduleAuto() {
  clearTimeout(autoTimer);
  const sec = num(cfg.間隔, 0);
  if (autoOn && sec > 0 && frames.length > 1) autoTimer = setTimeout(() => goTo(nextIndex()), sec * 1000);
}

// ---------- 音（巻取りの音を合成） ----------
let ac = null, whirGain = null, whirFilt = null, humGain = null, noiseBuf = null;
function initAudio() {
  if (ac || !soundOn) return;
  try {
    ac = new AudioContext();
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = ac.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    whirFilt = ac.createBiquadFilter(); whirFilt.type = 'bandpass'; whirFilt.Q.value = 0.7;
    whirGain = ac.createGain(); whirGain.gain.value = 0;
    src.connect(whirFilt).connect(whirGain).connect(ac.destination);
    src.start();
    const osc = ac.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = 95;
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 260;
    humGain = ac.createGain(); humGain.gain.value = 0;
    osc.connect(lp).connect(humGain).connect(ac.destination);
    osc.start();
  } catch (e) { ac = null; }
}
function click(vol, freq = 2500) {
  if (!ac || !soundOn) return;
  const s = ac.createBufferSource(); s.buffer = noiseBuf;
  const hp = ac.createBiquadFilter(); hp.type = 'bandpass'; hp.frequency.value = freq; hp.Q.value = 1.5;
  const g = ac.createGain(); const t = ac.currentTime;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
  s.connect(hp).connect(g).connect(ac.destination);
  s.start(t, Math.random()); s.stop(t + 0.06);
}
function playStart() { initAudio(); if (ac && ac.state === 'suspended') ac.resume(); click(0.5, 900); }
function playStop() { click(0.7, 600); }
function updateSound() {
  if (!ac) return;
  const vel = Math.max(0, ...wins.map(w => Math.abs(w.vel)));       // いちばん速い幕に合わせる
  const fast = clamp(vel / 8, 0, 1);                       // 速いほど高く大きい音
  const run = soundOn ? clamp(vel / rollSpeed(), 0, 1) : 0; // 遅い設定でも回転中は鳴らす
  const sp = run * (0.4 + 0.6 * fast);
  const t = ac.currentTime;
  whirGain.gain.setTargetAtTime(sp * 0.12, t, 0.05);
  whirFilt.frequency.setTargetAtTime(400 + sp * 1400, t, 0.05);
  humGain.gain.setTargetAtTime(sp > 0.02 ? 0.05 + sp * 0.04 : 0, t, 0.08);
}

// ---------- メインループ ----------
let lastT = performance.now(), lastNight = null;
function loop(now) {
  const dt = Math.max(1, now - lastT) / 1000;
  lastT = now;
  for (const w of wins) {
    step(w, now);
    w.vel = (w.pos - w.lastPos) / dt;
    if (Math.abs(w.vel) < 0.01) w.vel = 0;
    const cell = Math.floor(w.pos + 0.5);
    if (cell !== w.lastCell) { w.lastCell = cell; if (w.anim) click(0.25); }
    if (w.pos !== w.lastPos || w.vel !== 0) dirty = true;
    w.lastPos = w.pos;
  }
  const night = isNight();
  if (night !== lastNight) { lastNight = night; dirty = true; }
  if (dirty) { draw(); dirty = false; }
  updateSound();
  requestAnimationFrame(loop);
}

// ---------- 読み込み ----------
async function fetchText(url) {
  const r = await fetch(encodeURI(url) + '?t=' + Date.now(), { cache: 'no-store' });
  if (!r.ok && r.status !== 0) throw new Error(`${url} を読めません`);
  return r.text();
}
const hasFrames = text => /^\s*[\[［]\s*コマ\s*[\]］]/m.test(text);

// 次の順につないで返す。後ろにあるものほど優先される
//   settings.txt（共通） → データの「設定ファイル」で指定したもの → データ自身の [設定] と [コマ]
async function readSource() {
  const settings = [], data = [];         // それぞれ { name, text }
  for (const h of fileHandles) {          // 手動で選んだファイル
    const f = await h.getFile(), text = await f.text();
    (hasFrames(text) ? data : settings).push({ name: f.name, text });
  }
  if (!data.length) {
    try {
      data.push({ name: DATA_URL, text: await fetchText(DATA_URL) });
    } catch (e) {
      throw new Error(`${DATA_URL} を読めません`);
    }
  }
  const picked = name => settings.some(s => s.name === name);
  const named = parse(data.map(d => d.text).join('\n')).c.設定ファイル;
  if (named && named !== SETTINGS_URL && !picked(named)) {
    try {
      settings.unshift({ name: named, text: await fetchText(named) });
    } catch (e) {
      throw new Error(`${named} を読めません`);
    }
  }
  if (!picked(SETTINGS_URL)) {
    try {
      settingsText = await fetchText(SETTINGS_URL);
    } catch (e) {
      // 一度読めていれば、保存中などの一時的な失敗とみなして前回の内容を使う
    }
    if (settingsText !== null) settings.unshift({ name: SETTINGS_URL, text: settingsText });
  }
  // 手動で選んだときも settings.txt を必ず先頭（いちばん弱い）にする
  settings.sort((a, b) => (b.name === SETTINGS_URL) - (a.name === SETTINGS_URL));
  const all = [...settings, ...data];
  return { text: all.map(f => f.text).join('\n'), src: all.map(f => f.name).join(' ＋ ') };
}

async function apply(text, src) {
  const { c, fr } = parse(text);
  cfg = { ...c, ...cycleManual };
  frames = fr.length ? fr : [{}];
  const switched = src !== source;       // 別のデータに切り替わったら「開始」のコマから
  srcText = text; source = src;
  await loadFonts();
  rebuild();
  if (!started || switched) {
    started = true;
    cur = clamp(Math.round(num(cfg.開始, 1)) - 1, 0, frames.length - 1);
    placeRolls();
    scheduleAuto();
  } else {
    cur = Math.min(cur, frames.length - 1);
    alignRolls();                        // コマが増減して幕の上の位置が変わったら、そこまで送る
  }
  updateHelp();
}

// 送らずに、今のコマの位置へ直接置く
function placeRolls() {
  for (const w of wins) {
    w.anim = null;
    w.cur = w.lastCell = w.map[cur];
    w.pos = w.lastPos = w.cur + stopShift(w);
  }
}

async function reload(force) {
  try {
    const { text, src } = await readSource();
    lastError = '';
    if (force || text !== srcText) {
      await apply(text, src);
      toast(`${src} を読み込みました（${frames.length}コマ）`);
    }
  } catch (e) {
    if (!started) {
      await apply(LAYOUT.sample, '内蔵サンプル');
      toast(location.protocol !== 'file:'
        ? `${e.message}。内蔵サンプルを表示しています。`
        : `${e.message}。内蔵サンプルを表示しています。start.bat から起動するか、O キーで設定とデータのファイルを選んでください。`, 9000);
    } else if (force || e.message !== lastError) {
      toast('読み込みに失敗しました: ' + e.message, 5000);
    }
    lastError = e.message;
  }
}

async function openFile() {
  if (window.showOpenFilePicker) {
    try {
      const hs = await window.showOpenFilePicker({ multiple: true, types: [{ description: 'テキスト', accept: { 'text/plain': ['.txt'] } }] });
      fileHandles = hs;
      await reload(true);
    } catch (e) { /* キャンセル */ }
  } else {
    toast('このブラウザではファイル選択が使えません。ファイルをドラッグ＆ドロップしてください。');
  }
}

// ---------- ヘルプ・通知 ----------
let toastTimer = null;
function toast(msg, ms = 3000) {
  toastEl.textContent = msg;
  toastEl.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('on'), ms);
}

function frameLabel(f) {
  if (f.帯 !== undefined) return f.帯.replace(/\n/g, ' ');
  if (f.全面 !== undefined) return f.全面.replace(/\n/g, ' ');
  const dest = f.行先 || [f.左行先, f.右行先].filter(Boolean).join('・');
  const s = [f.種別, f.愛称, dest].filter(Boolean).join(' ').replace(/\n/g, '');
  return s || '（白幕）';
}

function updateHelp() {
  if (!helpOn) return;
  const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  helpEl.innerHTML = `
    <h2>方向幕 — 操作</h2>
    <div class="row"><div>
      <kbd>→</kbd> <kbd>Space</kbd> クリック … 次のコマ<br>
      <kbd>←</kbd> … 前のコマ　<kbd>1</kbd>〜<kbd>9</kbd> <kbd>0</kbd> … そのコマへ<br>
      <kbd>Home</kbd> / <kbd>End</kbd> … 最初 / 最後のコマ
    </div><div>
      <kbd>A</kbd> 自動送り: ${autoOn ? 'ON' : 'OFF'}（${esc(cfg.間隔)}秒・${esc(cfg.順番)}）　<kbd>L</kbd> 照明: ${lightName()}　<kbd>G</kbd> Hゴム: ${esc(rubberName())}<br>
      <kbd>M</kbd> 音: ${soundOn ? 'ON' : 'OFF'}　<kbd>D</kbd> 減光: ${dimManual ? 'ON' : (isNight() ? '夜間' : 'OFF')}${
        Object.entries(CYCLE).map(([key, [item]]) => `　<kbd>${key.toUpperCase()}</kbd> ${item}: ${esc(cfg[item])}`).join('')}<br>
      <kbd>R</kbd> 再読み込み　<kbd>O</kbd> ファイルを選ぶ　<kbd>F</kbd> 全画面　<kbd>H</kbd> 閉じる
    </div></div>
    <div style="margin-top:8px;color:#aaa">読み込み元: ${esc(source)} ／ ${frames.length}コマ ／ フォント: ${esc(fileFamily(cfg.フォントファイル) ? cfg.フォントファイル : (cfg.フォント名 || '（代替フォント）'))} ／ ピクト: ${esc(pictFont() ? (cfg.ピクトフォントファイル || cfg.ピクトフォント名) : 'なし')}</div>
    <ol>${frames.map((f, i) => `<li data-i="${i}" class="${i === cur ? 'cur' : ''}">${esc(frameLabel(f))}</li>`).join('')}</ol>`;
}

function toggleHelp() {
  helpOn = !helpOn;
  helpEl.style.display = helpOn ? 'block' : 'none';
  document.body.classList.toggle('cursor', helpOn);
  updateHelp();
}

helpEl.addEventListener('click', e => {
  e.stopPropagation();
  const li = e.target.closest('li');
  if (li) goTo(+li.dataset.i);
});

// ---------- 入力 ----------
addEventListener('keydown', e => {
  initAudio();
  const k = e.key;
  if (k === 'ArrowRight' || k === ' ' || k === 'Enter' || k === 'ArrowDown') goTo(nextIndex(1));
  else if (k === 'ArrowLeft' || k === 'ArrowUp') goTo(nextIndex(-1));
  else if (k === 'Home') goTo(0);
  else if (k === 'End') goTo(frames.length - 1);
  else if (/^[0-9]$/.test(k)) goTo(k === '0' ? 9 : +k - 1);
  else if (k === 'h' || k === 'H' || k === '?') toggleHelp();
  else if (k === 'r' || k === 'R') reload(true);
  else if (k === 'o' || k === 'O') openFile();
  else if (k === 'l' || k === 'L') {
    const names = Object.keys(LIGHTS);
    lightManual = names[(names.indexOf(lightName()) + 1) % names.length];
    rebuild(); dirty = true; toast('照明: ' + lightManual); updateHelp();
  }
  else if (k === 'g' || k === 'G') {
    rubberManual = RUBBER_KEYS[(RUBBER_KEYS.indexOf(rubberName()) + 1) % RUBBER_KEYS.length];
    rebuild(); toast('Hゴム: ' + rubberManual); updateHelp();
  }
  else if (CYCLE[k.toLowerCase()]) {
    const [item, values] = CYCLE[k.toLowerCase()];
    cfg[item] = cycleManual[item] = values[(values.indexOf(cfg[item]) + 1) % values.length];
    rebuild(); toast(`${item}: ${cfg[item]}`); updateHelp();
  }
  else if (k === 'a' || k === 'A') { autoOn = !autoOn; scheduleAuto(); toast('自動送り ' + (autoOn ? 'ON' : 'OFF')); updateHelp(); }
  else if (k === 'm' || k === 'M') { soundOn = !soundOn; toast('音 ' + (soundOn ? 'ON' : 'OFF')); updateHelp(); }
  else if (k === 'd' || k === 'D') { dimManual = !dimManual; dirty = true; updateHelp(); }
  else if (k === 'f' || k === 'F') {
    if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen();
  } else return;
  e.preventDefault();
});
cv.addEventListener('click', () => { initAudio(); goTo(nextIndex(1)); });
cv.addEventListener('contextmenu', e => { e.preventDefault(); goTo(nextIndex(-1)); });

addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', async e => {
  e.preventDefault();
  // 設定とデータの2つをまとめて落としてもよい。取得は最初の await より前に始める必要がある
  const files = [...e.dataTransfer.files];
  const items = [...e.dataTransfer.items].filter(i => i.kind === 'file');
  if (items.length && items[0].getAsFileSystemHandle) {
    const hs = (await Promise.all(items.map(i => i.getAsFileSystemHandle()))).filter(h => h && h.kind === 'file');
    if (hs.length) { fileHandles = hs; await reload(true); return; }
  }
  if (files.length) {
    fileHandles = files.map(f => ({ getFile: async () => f }));
    await reload(true);
  }
});

let resizeTimer = null;
addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (started) rebuild(); }, 150);
});

// 起動
(async () => {
  await reload(true);
  requestAnimationFrame(loop);
  // 定義ファイルの変更を監視（3秒ごと）
  setInterval(() => reload(false), 3000);
  setInterval(() => { dirty = true; if (helpOn) updateHelp(); }, 30000);
})();
