'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const http = require('http');
const { execFileSync } = require('child_process');
const os = require('os');
const path = require('path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'album-skins-panel-'));
process.env.ALBUM_SKINS_HOME = path.join(root, 'home');
process.env.T3CODE_HOME = path.join(root, 't3'); // 不存在，等于没装；测试不碰本机真实主题
const library = require('./library');
const { createPanel } = require('./panel');

const builtin = library.loadAlbums();
const fake = (n) => ({ ...builtin[0], slug: `c-${n}`, title: `专辑${n}`, itunesId: n });

test('移除内置专辑后能恢复，配色还是手调的那份', async () => {
  library.removeAlbum('fantasy');
  assert.ok(!library.loadAlbums().some((a) => a.slug === 'fantasy'));
  const original = builtin.find((a) => a.slug === 'fantasy');
  const restored = await library.addAlbum({ itunesId: original.itunesId, title: 'x', artwork: '' });
  assert.deepStrictEqual(restored, original);
  assert.strictEqual(library.loadAlbums().length, builtin.length);
});

test('满 32 张、重复添加、删到最后一张都要拦住', async () => {
  library.saveStore({ albums: Array.from({ length: library.MAX_ALBUMS - builtin.length }, (_, i) => fake(i + 1)) });
  await assert.rejects(library.addAlbum({ itunesId: 999, title: '新' }), /最多 32 张/);
  library.removeAlbum('c-1');
  await assert.rejects(library.addAlbum({ itunesId: 2, title: '重复' }), /已经在列表里/);
  library.saveStore({ albums: [], hidden: builtin.slice(1).map((a) => a.slug) });
  assert.throws(() => library.removeAlbum(builtin[0].slug), /至少要留一张/);
  library.saveStore({ albums: [], hidden: [] });
});

test('旧版 albums.json（只有 albums 字段）照样能读', () => {
  fs.writeFileSync(path.join(library.home(), 'albums.json'), JSON.stringify({ albums: [fake(7)] }));
  assert.strictEqual(library.loadAlbums().at(-1).slug, 'c-7');
  library.saveStore({ albums: [] });
});

test('网页面板：没口令、Host 不是本机、动作不存在的都拒绝', async () => {
  const server = createPanel('secret', require('../targets/t3code'));
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const { port } = server.address();
  const call = (url, { method = 'GET', body, headers } = {}) => new Promise((resolve, reject) => {
    const request = http.request({ port, host: '127.0.0.1', path: url, method, headers }, (response) => {
      let text = '';
      response.on('data', (part) => { text += part; }).on('end', () => resolve({ status: response.statusCode, text }));
    });
    request.on('error', reject);
    request.end(body);
  });
  try {
    assert.strictEqual((await call('/')).status, 404);
    assert.strictEqual((await call('/wrong/')).status, 404);
    assert.strictEqual((await call('//')).status, 404, '畸形路径不能让进程退出');
    assert.strictEqual((await call('/secret/', { headers: { host: 'evil.example:80' } })).status, 404);
    assert.match((await call('/secret/')).text, /专辑皮肤/);
    assert.strictEqual((await call('/secret/api/constructor', { method: 'POST' })).status, 404);
    assert.strictEqual(JSON.parse((await call('/secret/api/state', { method: 'POST' })).text).albums.length, builtin.length);
    assert.match((await call('/secret/api/state', { method: 'POST', body: '不是 JSON' })).text, /请求格式不对/);
    assert.strictEqual((await call('/secret/api/state')).status, 404, '只收 POST');
  } finally {
    server.close();
  }
});

test('面板动作：只碰自己管的工具，连点几张时最后点的生效，出错说中文', async () => {
  const { run } = require('./panel-actions');
  const [first, second] = builtin;
  const used = [];
  const tool = { id: 'x', title: '假工具', current: () => used.at(-1), use: (album) => { used.push(album.slug); } };
  assert.strictEqual((await run('state', {}, tool)).using, null);
  const states = await Promise.all([first, second].map(({ itunesId }) => run('use', { itunesId }, tool)));
  assert.deepStrictEqual(used, [first.slug, second.slug]);
  assert.strictEqual(states[1].using, second.itunesId);
  assert.ok(!(await run('remove', { itunesId: first.itunesId }, tool)).albums.some((a) => a.itunesId === first.itunesId));
  library.saveStore({ hidden: [] });
  assert.match((await run('use', { itunesId: 5, title: 'x', artist: 'y', artwork: 'https://evil.example/a.png' }, tool)).error, /已经不在了/);
  tool.use = () => { throw new Error('装不上'); };
  assert.strictEqual((await run('use', { itunesId: second.itunesId }, tool)).error, '装不上');
});

test('断网时：本机已有的小图照样显示，搜索的报错是中文', async () => {
  const { run } = require('./panel-actions');
  const [first, second] = builtin;
  const saved = globalThis.fetch;
  fs.mkdirSync(path.join(library.home(), 'thumbs'), { recursive: true });
  fs.writeFileSync(path.join(library.home(), 'thumbs', `${first.slug}.jpg`), 'x');
  globalThis.fetch = async () => { throw new TypeError('fetch failed'); };
  try {
    assert.deepStrictEqual(Object.keys(await run('thumbs', { ids: [first.itunesId, second.itunesId] })), [String(first.itunesId)]);
    assert.match((await run('search', { term: 'x' })).error, /连不上 iTunes/);
  } finally {
    globalThis.fetch = saved;
  }
});

test('专辑库已经改好但 T3 Code 没跟上时，命令不算失败，只说明', () => {
  const themes = path.join(process.env.T3CODE_HOME, 'userdata', 'themes');
  fs.mkdirSync(themes, { recursive: true });
  fs.writeFileSync(path.join(themes, 'album-jay.json'), '{}');
  for (let i = 0; i < 32; i++) fs.writeFileSync(path.join(themes, `other-${i}.json`), '{}');
  library.saveStore({ t3Themes: ['album-jay'] });
  const text = execFileSync(process.execPath, [path.join(__dirname, '..', 'cli.js'), 'remove', 'fantasy'], { encoding: 'utf8' });
  assert.match(text, /已移除《范特西》[^]*T3 Code 没同步上：T3 Code 最多 32 个主题/);
  assert.ok(!library.loadAlbums().some((a) => a.slug === 'fantasy'));
  library.saveStore({ t3Themes: [], hidden: [] });
});

test.after(() => fs.rmSync(root, { recursive: true, force: true }));
