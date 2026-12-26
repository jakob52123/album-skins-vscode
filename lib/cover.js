// 给不能写遮罩样式的工具准备封面，效果直接做进 PNG。纯 Node，无依赖。
// fadeCover：右侧全显、往左淡掉（T3 Code、网页面板）；paneCover：整张封面放在宽画布偏左处（Orca）。
'use strict';
const zlib = require('zlib');
const { crc32, decodePng } = require('./palette');

// [离右边缘的距离（占图宽）, 不透明度]。VS Code 版按窗口宽度渐隐（25% / 62%），这里按图宽换算。
const FADE = [[0, 1], [0.35, 0.75], [0.95, 0]];

function fadeAt(distance) {
  for (let i = 1; i < FADE.length; i++) {
    const [x0, v0] = FADE[i - 1];
    const [x1, v1] = FADE[i];
    if (distance <= x1) return v0 + (v1 - v0) * ((distance - x0) / (x1 - x0));
  }
  return 0;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

function encodeRgba(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    let best = Infinity;
    for (const filter of [1, 2, 3]) { // 每行挑残差最小的滤波，照片类图片比固定一种小不少
      const line = Buffer.alloc(stride + 1, filter);
      let cost = 0;
      for (let x = 0; x < stride; x++) {
        const at = y * stride + x;
        const a = x >= 4 ? rgba[at - 4] : 0;
        const b = y ? rgba[at - stride] : 0;
        const value = (rgba[at] - (filter === 1 ? a : filter === 2 ? b : (a + b) >> 1)) & 255;
        line[x + 1] = value;
        cost += Math.min(value, 256 - value);
      }
      if (cost < best) {
        best = cost;
        line.copy(raw, y * (stride + 1));
      }
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}

/** PNG 封面 → 带渐隐透明通道的 PNG。比 minWidth 窄的在左侧补透明边（渐隐到左边本来就是全透明）。 */
function fadeCover(png, minWidth = 0) {
  const { width, height, pixels } = decodePng(png);
  const outWidth = Math.max(width, minWidth);
  const pad = outWidth - width;
  const rgba = new Uint8Array(outWidth * height * 4);
  for (let x = 0; x < width; x++) {
    const opacity = Math.round(255 * fadeAt(width > 1 ? 1 - x / (width - 1) : 0));
    if (!opacity) continue; // 全透明的像素颜色归零，压缩后更小
    for (let y = 0; y < height; y++) {
      const from = (y * width + x) * 3;
      const to = (y * outWidth + pad + x) * 4;
      rgba[to] = pixels[from];
      rgba[to + 1] = pixels[from + 1];
      rgba[to + 2] = pixels[from + 2];
      rgba[to + 3] = opacity;
    }
  }
  return encodeRgba(outWidth, height, rgba);
}

// Orca 的背景图铺满整个窗口，但侧边栏和右侧文档都不透明，只有中间的聊天 / 终端透得出来。
// 所以封面中心放在窗口宽度的 40% 处：分栏时正好落在聊天栏里，不分栏时也能看到整张。
const PANE = { ratio: 1.6, minHeight: 400, center: 0.4, feather: 0.07 };
const MAX_GAIN = 1.8;
const LIGHT_FLOOR = 100; // 浅色模式的封面黑到这里为止，不然压在上面的灰色小字看不清

/** 聊天栏最多只透 20%，暗封面会糊成一片黑：深色模式把亮部提到接近满亮度，已经够亮的不动。 */
function darkGain(pixels) {
  const histogram = new Uint32Array(256);
  for (let i = 0; i < pixels.length; i += 3) {
    histogram[Math.round(0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2])]++;
  }
  let [level, left] = [255, pixels.length / 3 * 0.05];
  while (level > 1 && (left -= histogram[level]) > 0) level--;
  return Math.min(MAX_GAIN, Math.max(1, 235 / level));
}

/** PNG 封面 → 宽画布 PNG：封面保持原比例，左右边缘淡出，其余透明。 */
function paneCover(png, mode) {
  const { width, height, pixels } = decodePng(png);
  const outHeight = Math.max(height, PANE.minHeight, Math.ceil(width / PANE.ratio));
  const outWidth = Math.round(outHeight * PANE.ratio);
  const left = Math.min(outWidth - width, Math.max(0, Math.round(outWidth * PANE.center - width / 2)));
  const top = (outHeight - height) >> 1;
  const gain = darkGain(pixels);
  const adjust = mode === 'dark' ? (v) => Math.min(255, v * gain) : (v) => LIGHT_FLOOR + v * (1 - LIGHT_FLOOR / 255);
  // 每通道只留 5 位：最多透 20%，看不出差别，文件小一半以上。
  const tone = Uint8Array.from({ length: 256 }, (_, v) => Math.round(adjust(v) / 255 * 31) * 255 / 31);
  const feather = width * PANE.feather;
  const rgba = new Uint8Array(outWidth * outHeight * 4);
  for (let x = 0; x < width; x++) {
    const opacity = Math.round(255 * Math.min(1, (Math.min(x, width - 1 - x) + 1) / feather));
    for (let y = 0; y < height; y++) {
      const from = (y * width + x) * 3;
      const to = ((y + top) * outWidth + left + x) * 4;
      for (let c = 0; c < 3; c++) rgba[to + c] = tone[pixels[from + c]];
      rgba[to + 3] = opacity;
    }
  }
  return encodeRgba(outWidth, outHeight, rgba);
}

module.exports = { fadeAt, fadeCover, paneCover };
