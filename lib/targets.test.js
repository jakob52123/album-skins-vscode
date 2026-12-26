'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { contrast } = require('./color');
const { fadeAt, fadeCover, paneCover } = require('./cover');
const { decodePng } = require('./palette');
const { MAX_ALBUMS, findAlbum, loadAlbums, loadStore, paneCoverFile, saveStore } = require('./library');
const targets = require('../targets');
const t3code = require('../targets/t3code');
const orca = require('../targets/orca');

process.env.ALBUM_SKINS_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'album-skins-test-'));
const albums = loadAlbums();
const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/;

/** 1×1 PNG 不够看渐隐，这里借 fadeCover 自己的输出再喂回去：decodePng 支持 RGBA。 */
function solidPng(w = 20, h = 2, value = 200) {
  const { crc32 } = require('./palette');
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w, 0); header.writeUInt32BE(h, 4); header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3, value)]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(Buffer.concat(Array(h).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
}

test('渐隐：右边缘全显，往左单调变淡，左边缘全透明', () => {
  assert.strictEqual(fadeAt(0), 1);
  assert.strictEqual(fadeAt(1), 0);
  for (let d = 0; d < 1; d += 0.05) assert.ok(fadeAt(d) >= fadeAt(d + 0.05), `${d}`);
  const { width, height, pixels } = decodePng(fadeCover(solidPng()));
  assert.deepStrictEqual([width, height], [20, 2]);
  assert.strictEqual(pixels[19 * 3], 200);
  assert.strictEqual(pixels[0], 0);
  const padded = decodePng(fadeCover(solidPng(), 30));
  assert.deepStrictEqual([padded.width, padded.height], [30, 2]);
  assert.strictEqual(padded.pixels[29 * 3], 200);
  assert.strictEqual(padded.pixels[5 * 3], 0);
});

test('适配器清单：id 不重复，接口齐全', () => {
  assert.strictEqual(new Set(targets.map((t) => t.id)).size, targets.length);
  for (const target of targets) {
    for (const method of ['detect', 'build', 'install', 'uninstall']) assert.strictEqual(typeof target[method], 'function', `${target.id}.${method}`);
  }
});

test('T3 Code：id、名称长度、颜色格式、CSS 都在应用允许的范围内', () => {
  for (const album of albums) {
    const theme = t3code.theme(album);
    assert.match(`album-${album.slug}`, /^[a-z0-9][a-z0-9-]{0,47}$/);
    assert.ok(theme.name.length <= 48);
    for (const colors of [theme.colors, theme.variants.light]) {
      for (const [role, value] of Object.entries(colors)) assert.match(value, HEX, `${album.slug} ${role}`);
      assert.ok(contrast(colors.text, colors.messageSurface) >= 7);
      assert.ok(contrast(colors.accentForeground, colors.accent) >= 4.5);
    }
    assert.doesNotMatch(theme.css, /NaN|undefined|url\(|@import/);
  }
});

test('T3 Code：只动自己写过的主题，用户自己的 album-* 不碰；t3 命令没了也能卸载', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'album-skins-t3-'));
  const themes = path.join(home, 'userdata', 'themes');
  const saved = [process.env.T3CODE_HOME, process.env.PATH];
  fs.mkdirSync(themes, { recursive: true });
  for (const ext of ['json', 'png']) fs.writeFileSync(path.join(themes, `album-mine.${ext}`), '我的');
  const cover = path.join(home, 'cover.png');
  fs.writeFileSync(cover, solidPng());
  const shared = (list) => ({ albums: list, covers: new Map(list.map((a) => [a.slug, cover])) });
  try {
    [process.env.T3CODE_HOME, process.env.PATH] = [home, '/nonexistent'];
    assert.ok(!t3code.installed(), '只有用户自己的主题，不算装过');
    t3code.install(shared(albums.slice(0, 2)));
    assert.ok(t3code.installed());
    t3code.install(shared(albums.slice(0, 1)));
    assert.ok(!fs.existsSync(path.join(themes, `album-${albums[1].slug}.json`)));
    fs.writeFileSync(path.join(home, 'userdata', 'settings.json'), JSON.stringify({ defaultTheme: `album-${albums[0].slug}` }));
    assert.strictEqual(t3code.current(), albums[0].slug);
    assert.match(t3code.uninstall(), /没能把 T3 Code 切回默认主题/);
    assert.deepStrictEqual(fs.readdirSync(themes).sort(), ['album-mine.json', 'album-mine.png']);
  } finally {
    for (const [i, name] of ['T3CODE_HOME', 'PATH'].entries()) if (saved[i] === undefined) delete process.env[name]; else process.env[name] = saved[i];
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('Orca 封面：画布固定 16:10，封面整张保留、中心在 40% 处，两侧淡出', () => {
  for (const [w, h] of [[800, 800], [600, 800], [800, 597], [800, 300]]) {
    const png = paneCover(solidPng(w, h), 'light');
    assert.strictEqual(orca.imageProblem(png), null, `${w}×${h}`);
    const { width, height, pixels } = decodePng(png);
    assert.ok(Math.abs(width / height - 1.6) < 0.01);
    const row = height >> 1;
    const lit = Array.from({ length: width }, (_, x) => x).filter((x) => pixels[(row * width + x) * 3]);
    assert.strictEqual(lit.length, w, '封面没有被裁掉');
    if (w <= h) assert.ok(Math.abs((lit[0] + lit.at(-1)) / 2 / width - 0.4) < 0.01);
  }
  assert.ok(decodePng(paneCover(solidPng(800, 800, 60), 'dark')).pixels[(400 * 1280 + 512) * 3] > 90, '深色模式提亮暗封面');
  assert.ok(decodePng(paneCover(solidPng(800, 800, 0), 'light')).pixels[(400 * 1280 + 512) * 3] > 90, '浅色模式不能有纯黑，否则小字看不清');
});

/** 给每张专辑放好假封面，build / use 会到专辑库目录里取。 */
function fakePaneCovers() {
  const png = paneCover(solidPng(640, 400), 'light');
  for (const { slug } of albums) {
    for (const mode of ['dark', 'light']) {
      fs.mkdirSync(path.dirname(paneCoverFile(slug, mode)), { recursive: true });
      fs.writeFileSync(paneCoverFile(slug, mode), png);
    }
  }
}

test('Orca：清单里的每个文件都会生成，颜色格式正确', () => {
  fakePaneCovers();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'album-skins-orca-'));
  const read = (file) => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  orca.build(dir, { albums, version: '0.0.0' });
  const { contributes } = read('orca-plugin.json');
  assert.strictEqual(contributes.themes.length, albums.length * 2 + 2);
  for (const { path: file } of contributes.themes) {
    const theme = read(file);
    assert.ok(fs.existsSync(path.join(dir, theme.background.path)), file);
    for (const [token, value] of Object.entries(theme.tokens)) assert.match(value, HEX, `${file} ${token}`);
  }
  for (const { path: file } of contributes.terminalThemes) {
    for (const value of Object.values(read(file).terminal)) assert.match(value, HEX, file);
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Orca：「当前专辑」排最前，id 不随专辑变，专辑没了退回第一张', () => {
  fakePaneCovers();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'album-skins-orca-'));
  const read = (file) => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  for (const [orcaCurrent, slug] of [['fantasy', 'fantasy'], ['jay', 'jay'], ['已移除', albums[0].slug], [null, albums[0].slug]]) {
    orca.build(dir, { albums, orcaCurrent, version: '0.0.0' });
    const { contributes } = read('orca-plugin.json');
    for (const list of [contributes.themes, contributes.terminalThemes]) {
      assert.deepStrictEqual(list.slice(0, 2).map((t) => t.id), ['current-dark', 'current-light']);
    }
    for (const mode of ['dark', 'light']) {
      for (const sub of ['themes', 'terminal']) assert.deepStrictEqual(read(`${sub}/current-${mode}.json`), read(`${sub}/${slug}-${mode}.json`));
    }
  }
  assert.ok(MAX_ALBUMS * 2 + 2 <= 64, 'Orca 一个插件最多 64 个主题');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Orca：use 记住当前专辑，安装失败要退回原值', () => {
  fakePaneCovers();
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'album-skins-bin-'));
  const saved = process.env.PATH;
  const fake = (install) => fs.writeFileSync(path.join(bin, 'orca'), `#!/bin/sh
[ "$2" = install ] && exit ${install}
[ "$2" = list ] && echo '{"result":{"plugins":[{"pluginKey":"local.album-skins","source":{"reference":"${process.env.ALBUM_SKINS_HOME}/orca"}}]}}'
exit 0
`, { mode: 0o755 });
  const album = (slug) => albums.find((a) => a.slug === slug);
  try {
    process.env.PATH = `${bin}:/bin:/usr/bin`;
    fake(0);
    assert.strictEqual(orca.current(), null);
    assert.match(orca.use(album('jay'), { albums, version: '0.0.0' }), /已换成/);
    assert.strictEqual(orca.current(), 'jay');
    fake(1);
    assert.throws(() => orca.use(album('fantasy'), { albums, version: '0.0.0' }));
    assert.strictEqual(loadStore().orcaCurrent, 'jay');
  } finally {
    process.env.PATH = saved;
    saveStore({ orcaCurrent: undefined });
    fs.rmSync(bin, { recursive: true, force: true });
  }
});

test('Orca：是否已装看 Orca 的插件列表，来源目录也要对得上', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'album-skins-orca-'));
  const list = (...plugins) => JSON.stringify({ result: { plugins } });
  const mine = (reference) => ({ pluginKey: 'local.album-skins', source: { reference } });
  assert.ok(orca.isInstalled(list(mine(dir)), dir));
  assert.ok(orca.isInstalled(list(mine(fs.realpathSync(dir))), dir), 'Orca 记的可能是真实路径');
  assert.ok(!orca.isInstalled(list(mine('/Users/someone/.album-skins/orca')), dir), '别的专辑库装的不算');
  assert.ok(!orca.isInstalled(list({ pluginKey: 'other.plugin', source: { reference: dir } }), dir));
  assert.ok(!orca.isInstalled(list(), dir));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Orca：不符合背景图限制的封面要报错，不能悄悄装进去', () => {
  assert.strictEqual(orca.imageProblem(solidPng(640, 360)), null);
  assert.match(orca.imageProblem(solidPng(639, 360)), /至少要/);
  assert.match(orca.imageProblem(solidPng(4097, 360)), /不能超过/);
  assert.match(orca.imageProblem(Buffer.concat([solidPng(640, 360), Buffer.alloc(2 * 1024 * 1024)])), /2 MB/);
});

test('找专辑：slug、全名、唯一的部分名称都行，歧义和找不到要报错', () => {
  assert.strictEqual(findAlbum(albums, '范特西').slug, 'fantasy');
  assert.strictEqual(findAlbum(albums, 'yehuimei').slug, 'yehuimei');
  assert.strictEqual(findAlbum(albums, '七里').slug, 'common-jasmine');
  assert.throws(() => findAlbum(albums, '的'), /对应多张/);
  assert.throws(() => findAlbum(albums, '不存在的专辑'), /没有这张专辑/);
});
