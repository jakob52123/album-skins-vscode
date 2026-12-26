'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const http = require('http');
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

test('满 31 张、重复添加、删到最后一张都要拦住', async () => {
  library.saveStore({ albums: Array.from({ length: library.MAX_ALBUMS - builtin.length }, (_, i) => fake(i + 1)) });
  await assert.rejects(library.addAlbum({ itunesId: 999, title: '新' }), /最多 31 张/);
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

test('面板：没口令、Host 不是本机、封面地址不是 Apple 的都拒绝', async () => {
  const server = createPanel('secret');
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
    const bad = await call('/secret/api/add', { method: 'POST', body: JSON.stringify({ album: { itunesId: 5, title: 'x', artwork: 'http://127.0.0.1/x.png' } }) });
    assert.strictEqual(bad.status, 400);
    assert.match(bad.text, /不完整/);
    assert.strictEqual((await call('/secret/cover/..%2F..%2Falbums')).status, 404);
  } finally {
    server.close();
  }
});

test('专辑库已经改好但同步失败时，只报没同步上，不抛错', async () => {
  const { refresh } = require('./apply');
  const themes = path.join(process.env.T3CODE_HOME, 'userdata', 'themes');
  fs.mkdirSync(themes, { recursive: true });
  fs.writeFileSync(path.join(themes, 'album-jay.json'), '{}');
  library.saveStore({ t3Themes: ['album-jay'] });
  const saved = [process.env.PATH, globalThis.fetch];
  process.env.PATH = '/usr/bin:/bin'; // 不碰本机的 orca
  globalThis.fetch = async () => { throw new Error('断网'); };
  try {
    assert.match((await refresh()).join(), /T3 Code 没同步上/);
  } finally {
    [process.env.PATH, globalThis.fetch] = saved;
    library.saveStore({ t3Themes: [] });
  }
});

test.after(() => fs.rmSync(root, { recursive: true, force: true }));
