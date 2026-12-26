'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { contrast, hexify, mix } = require('./color');
const { fadeAt, fadeCover, paneCover } = require('./cover');
const { decodePng } = require('./palette');
const { coverFile, findAlbum, loadAlbums, paneCoverFile, removeAlbum, saveStore } = require('./library');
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

const MUTED = '#707070';
/** 纯色封面处理完以后，最右边那个像素的颜色。 */
const rightmost = (value, mode, muted) => [...decodePng(paneCover(solidPng(20, 20, value), mode, muted)).pixels.slice(-3)];

/** 给每张专辑放好假封面，不用联网下载。 */
function fakeCovers() {
  const put = (file, png) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, png); };
  const [fade, pane] = [fadeCover(solidPng()), paneCover(solidPng(640, 400), 'light', MUTED)];
  for (const { slug } of albums) {
    put(coverFile(slug), fade);
    for (const mode of ['dark', 'light']) put(paneCoverFile(slug, mode), pane);
  }
}

/** 临时换掉环境变量，跑完恢复。 */
async function withEnv(env, run) {
  const saved = Object.fromEntries(Object.keys(env).map((name) => [name, process.env[name]]));
  Object.assign(process.env, env);
  try {
    await run();
  } finally {
    for (const [name, value] of Object.entries(saved)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
    saveStore({ albums: [], hidden: [], orcaCurrent: undefined, t3Themes: [] });
  }
}

test('T3 Code：只动自己写过的主题，用户自己的 album-* 不碰；正在用的专辑移除后也留到换下一张', async () => {
  fakeCovers();
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'album-skins-t3-'));
  const themes = path.join(home, 'userdata', 'themes');
  const settings = path.join(home, 'userdata', 'settings.json');
  const has = (slug) => fs.existsSync(path.join(themes, `album-${slug}.json`));
  fs.mkdirSync(themes, { recursive: true });
  for (const ext of ['json', 'png']) fs.writeFileSync(path.join(themes, `album-mine.${ext}`), '我的');
  await withEnv({ T3CODE_HOME: home, PATH: '/bin:/usr/bin' }, async () => {
    await t3code.sync();
    assert.ok(!has('jay'), '只有用户自己的主题，不算装过');
    await t3code.install();
    assert.ok(albums.every((a) => has(a.slug)));

    fs.writeFileSync(settings, JSON.stringify({ defaultTheme: 'album-jay' }));
    removeAlbum('jay');
    removeAlbum('fantasy');
    await t3code.sync();
    assert.ok(!has('fantasy'));
    assert.ok(has('jay'), '正在用的不能抽走');
    assert.strictEqual(t3code.current(), 'jay');

    fs.mkdirSync(path.join(home, 'bin'));
    fs.writeFileSync(path.join(home, 'bin', 't3'), `#!/bin/sh\necho "{\\"defaultTheme\\":\\"$3\\"}" > "${settings}"\n`, { mode: 0o755 });
    await t3code.use(albums.find((a) => a.slug === 'yehuimei'));
    assert.strictEqual(t3code.current(), 'yehuimei');
    await t3code.sync();
    assert.ok(!has('jay'), '换走以后再清');

    fs.rmSync(path.join(home, 'bin'), { recursive: true });
    assert.match(await t3code.uninstall(), /没能把 T3 Code 切回默认主题/, 't3 命令没了也能卸载');
    assert.deepStrictEqual(fs.readdirSync(themes).sort(), ['album-mine.json', 'album-mine.png']);
  });
  fs.rmSync(home, { recursive: true, force: true });
});

test('Orca 封面：整张保留不裁切，往左单调变淡，窄封面补到 Orca 要的宽度', () => {
  for (const [w, h] of [[800, 800], [600, 800], [800, 597]]) {
    const png = paneCover(solidPng(w, h), 'light', MUTED, 640);
    assert.strictEqual(orca.imageProblem(png), null, `${w}×${h}`);
    const { width, height, pixels } = decodePng(png); // decodePng 按不透明度把颜色压到黑底上
    assert.deepStrictEqual([width, height], [Math.max(w, 640), h]);
    const row = Array.from({ length: width }, (_, x) => pixels[((height >> 1) * width + x) * 3]);
    assert.strictEqual(row[0], 0);
    for (let x = 1; x < width; x++) assert.ok(row[x] >= row[x - 1], `${x}`);
    assert.ok(row[width - Math.round(w * 0.7)] > row.at(-1) * 0.5, '开着文档时露出的左边三分之一也要看得见');
  }
  assert.ok(rightmost(60, 'dark', MUTED)[0] > 90, '深色模式提亮暗封面');
});

test('Orca 封面：再极端的封面，压在上面的字也看得清', () => {
  for (const album of albums) {
    for (const [mode, value] of [['dark', 255], ['light', 0]]) { // 最伤字的情况：深色模式配全白封面，浅色模式配全黑封面
      const p = album[mode];
      const art = hexify(rightmost(value, mode, p['text-muted']).map((v) => v / 255));
      const behind = mix(p.bg, art, 0.2); // 聊天栏自己盖着 80% 的底色
      assert.ok(contrast(p.text, behind) >= 4.5, `${album.slug} ${mode} 正文`);
      assert.ok(contrast(p['text-muted'], behind) >= 3, `${album.slug} ${mode} 次要文字`);
    }
  }
});

test('Orca：清单里的每个文件都会生成，颜色格式正确', async () => {
  fakeCovers();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'album-skins-orca-'));
  const read = (file) => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  await orca.build(dir);
  const { contributes } = read('orca-plugin.json');
  for (const list of [contributes.themes, contributes.terminalThemes]) assert.deepStrictEqual(list.map((t) => t.id), ['current-dark', 'current-light'], '下拉框里只有一对');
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

test('Orca：只装当前这一张，换专辑不换 id，专辑没了退回第一张', async () => {
  fakeCovers();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'album-skins-orca-'));
  const read = (file) => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  for (const [orcaCurrent, slug] of [['fantasy', 'fantasy'], ['jay', 'jay'], ['已移除', albums[0].slug], [undefined, albums[0].slug]]) {
    saveStore({ orcaCurrent });
    await orca.build(dir);
    const album = albums.find((a) => a.slug === slug);
    for (const mode of ['dark', 'light']) {
      assert.deepStrictEqual(read(`themes/current-${mode}.json`), orca.appTheme(album, mode));
      assert.deepStrictEqual(read(`terminal/current-${mode}.json`), orca.terminalTheme(album, mode));
    }
    assert.deepStrictEqual(fs.readdirSync(path.join(dir, 'images')).sort(), [`${slug}-dark.png`, `${slug}-light.png`], '旧封面要清掉');
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Orca：装上了才记当前专辑；面板没装上不算主题失败；要批准时给出整条命令；只卸载装过的', async () => {
  fakeCovers();
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'album-skins-bin-'));
  const log = path.join(bin, 'log');
  const album = (slug) => albums.find((a) => a.slug === slug);
  const fake = (theme, panel) => fs.writeFileSync(path.join(bin, 'orca'), `#!/bin/sh
echo "$2 $3" >> "${log}"
case "$2 $3" in
  "install "*orca-panel) ${panel} ;;
  "install "*) ${theme} ;;
  list*) echo '{"result":{"plugins":[{"pluginKey":"local.album-skins-panel"},{"pluginKey":"other.plugin"}]}}' ;;
esac
`, { mode: 0o755 });
  await withEnv({ PATH: `${bin}:/bin:/usr/bin` }, async () => {
    fake('exit 0', 'exit 0');
    assert.strictEqual(orca.current(), null);
    assert.match(await orca.use(album('jay')), /已换成/);
    assert.strictEqual(orca.current(), 'jay');

    fake('exit 1', 'exit 0');
    await assert.rejects(orca.use(album('fantasy')));
    assert.strictEqual(orca.current(), 'jay');

    fake('exit 0', 'echo "Next step: To approve, add --approve abc123" >&2; exit 1');
    const text = await orca.install(album('fantasy'));
    assert.match(text, /主题已装好/);
    assert.match(text, /orca plugin install ".*orca-panel" --approve abc123/);
    assert.strictEqual(orca.current(), 'fantasy');

    fs.rmSync(log);
    await orca.uninstall();
    assert.deepStrictEqual(fs.readFileSync(log, 'utf8').trim().split('\n'), ['list --json', 'uninstall local.album-skins-panel']);
    assert.strictEqual(orca.current(), null);
  });
  fs.rmSync(bin, { recursive: true, force: true });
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
  assert.strictEqual(findAlbum([...albums, { ...albums[0], slug: 'c-1', title: 'Fantasy' }], 'fantasy').title, '范特西', '别的专辑正好叫这个名字也不能混');
  assert.throws(() => findAlbum(albums, '的'), /对应多张/);
  assert.throws(() => findAlbum(albums, '不存在的专辑'), /没有这张专辑/);
});
