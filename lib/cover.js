// 给不能写遮罩样式的工具准备封面，效果直接做进 PNG。纯 Node，无依赖。
// 两边都是整张封面、右侧全显、往左淡掉：fadeCover 给 T3 Code，paneCover 给 Orca（另调亮度，因为 Orca 最多只透 20%）。
'use strict';
const zlib = require('zlib');
const { rgb } = require('./color');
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
    chunk('IDAT', zlib.deflateSync(raw, { level: 4 })), chunk('IEND', Buffer.alloc(0))]);
}

/** 从右往左淡掉，opacityAt 收到离右边缘的距离（占封面宽）。比 minWidth 窄的在左侧补透明边（渐隐到左边本来就是全透明）。 */
function fade({ width, height, pixels }, opacityAt, minWidth = 0) {
  const outWidth = Math.max(width, minWidth);
  const pad = outWidth - width;
  const rgba = new Uint8Array(outWidth * height * 4);
  for (let x = 0; x < width; x++) {
    const opacity = Math.round(255 * opacityAt(width > 1 ? 1 - x / (width - 1) : 0));
    if (!opacity) continue; // 全透明的像素颜色归零，压缩后更小
    for (let y = 0; y < height; y++) {
      const from = (y * width + x) * 3;
      const to = (y * outWidth + pad + x) * 4;
      for (let c = 0; c < 3; c++) rgba[to + c] = pixels[from + c];
      rgba[to + 3] = opacity;
    }
  }
  return encodeRgba(outWidth, height, rgba);
}

/** T3 Code 用的封面。 */
const fadeCover = (png, minWidth) => fade(decodePng(png), fadeAt, minWidth);

// Orca 的背景图垫在整个窗口下面，和 T3 Code 一样按窗口高度放一张完整的封面、靠右、往左淡掉。
// 只在封面左边四成里淡：右侧开着文档时只看得到封面的左边三分之一，淡太多就等于没有。
const PANE_RAMP = 0.4;

/** 两头平缓的 S 形曲线。折线的拐点和左边缘会在平整的画面上显出竖线。 */
function paneFadeAt(distance) {
  const t = Math.min(1, (1 - distance) / PANE_RAMP);
  return t * t * (3 - 2 * t);
}

// 聊天栏最多只透 20%，封面原样放进去会又灰又闷，所以先把颜色调浓、明暗拉开。
const SATURATION = 1.25; // 再高，肤色会变成芥末黄
const MEDIAN = { dark: 100, light: 120 }; // 把亮度中位数调到这里：太暗的认不出人脸，太亮的糊成一片白
const GAMMA = [0.65, 1.5]; // 上面这一步最多调这么狠
const MAX_BLACK = 24; // 拉开明暗时，黑位和白位最多挪到这里
const MIN_WHITE = 142;
const LIGHT_FLOOR = 0.8; // 浅色模式的封面黑到「次要文字色 × 0.8」为止：再黑，压在上面的次要文字就看不清

const luma = (pixels, at) => 0.299 * pixels[at] + 0.587 * pixels[at + 1] + 0.114 * pixels[at + 2];

/** 三个通道的颜色查表：拉开明暗，中间调调到合适的亮度，再压进 floor–255。 */
function toneTables(pixels, median, floor) {
  const histogram = new Uint32Array(256);
  for (let i = 0; i < pixels.length; i += 3) histogram[Math.round(luma(pixels, i))]++;
  const percentile = (share) => {
    let [level, left] = [0, pixels.length / 3 * share];
    while (level < 255 && (left -= histogram[level]) > 0) level++;
    return level;
  };
  const black = Math.min(MAX_BLACK, percentile(0.01));
  const white = Math.max(MIN_WHITE, percentile(0.95));
  const stretch = (v) => Math.min(1, Math.max(0, (v - black) / (white - black)));
  const middle = Math.min(0.99, Math.max(0.01, stretch(percentile(0.5))));
  const gamma = Math.min(GAMMA[1], Math.max(GAMMA[0], Math.log(median / 255) / Math.log(middle)));
  // 每通道只留 5 位：最多透 20%，看不出差别，文件小一半以上。
  return floor.map((bottom) => Uint8Array.from({ length: 256 }, (_, v) => (
    Math.round((bottom + (255 - bottom) * stretch(v) ** gamma) / 255 * 31) * 255 / 31)));
}

/** 就地加浓颜色。到顶的通道不硬截断，否则肤色会偏黄。 */
function saturate(pixels) {
  for (let i = 0; i < pixels.length; i += 3) {
    const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]];
    const gray = luma(pixels, i);
    const [up, down] = [Math.max(r, g, b) - gray, gray - Math.min(r, g, b)];
    if (up < 1 || down < 1) continue;
    const amount = Math.min(SATURATION, (255 - gray) / up, gray / down);
    for (let c = 0; c < 3; c++) pixels[i + c] = Math.round(gray + (pixels[i + c] - gray) * amount);
  }
}

/** Orca 用的封面，深浅各一张。mutedText 是该模式下的次要文字色：浅色模式的暗部染成它，比中性灰干净。 */
function paneCover(png, mode, mutedText, minWidth) {
  const image = decodePng(png);
  const { pixels } = image;
  const floor = mode === 'dark' ? [0, 0, 0] : rgb(mutedText).map((v) => v * 255 * LIGHT_FLOOR);
  const tables = toneTables(pixels, MEDIAN[mode], floor);
  saturate(pixels);
  for (let i = 0; i < pixels.length; i++) pixels[i] = tables[i % 3][pixels[i]];
  return fade(image, paneFadeAt, minWidth);
}

module.exports = { fadeAt, fadeCover, paneCover };
