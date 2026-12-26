// 本地网页面板。只监听 127.0.0.1，每次启动换一个随机口令，别的网页和局域网里的设备都调不到。
'use strict';
const { randomBytes } = require('crypto');
const { execFile } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');
const itunes = require('./itunes');
const library = require('./library');
const { installAll, context, message, refresh } = require('./apply');
const targets = require('../targets');

function state(notes = []) {
  const problems = [...notes];
  return {
    max: library.MAX_ALBUMS, notes: problems,
    targets: targets.filter((t) => t.installed).map((t) => {
      const found = t.detect();
      let installed = false;
      try { installed = found && t.installed(); } catch (error) { problems.push(error.message); }
      return { id: t.id, title: t.title, found, installed, using: installed && t.current ? t.current() : null };
    }),
    albums: library.loadAlbums().map(({ slug, title, artist, year, itunesId, light, dark }) => ({ slug, title, artist, year, itunesId, light, dark })),
  };
}

const ACTIONS = {
  state: () => state(),
  search: async ({ term }) => (String(term || '').trim() ? itunes.search(String(term).trim()) : []),
  async add({ album }) {
    // 封面地址只认 Apple 的图床，不让面板去下载任意网址
    if (!Number.isInteger(album?.itunesId) || !/^https:\/\/[a-z0-9.-]+\.mzstatic\.com\//.test(album.artwork)) throw new Error('专辑信息不完整');
    const added = await library.addAlbum(album);
    return state([`已添加《${added.title}》`, ...await refresh()]);
  },
  async remove({ slug }) {
    library.removeAlbum(slug);
    return state(['已移除', ...await refresh()]);
  },
  async use({ target: id, slug }) {
    const target = targets.find((t) => t.id === id && t.installed && t.use);
    if (!target) throw new Error('这个工具不能从面板切换');
    if (!target.installed()) throw new Error(`还没装进 ${target.title}，先点「安装」`);
    return state([await target.use(library.findAlbum(library.loadAlbums(), slug), await context())]);
  },
  install: async () => state([installAll(await context())]),
};

function readBody(request) {
  return new Promise((resolve, reject) => {
    let text = '';
    request.on('data', (part) => {
      text += part;
      if (text.length > 1e5) { reject(new Error('请求太大')); request.destroy(); }
    });
    request.on('end', () => { try { resolve(JSON.parse(text || '{}')); } catch (error) { reject(error); } });
    request.on('error', reject);
  });
}

function createPanel(token) {
  let queue = Promise.resolve(); // 会改文件的操作排队，避免连点时互相覆盖
  return http.createServer(async (request, response) => {
    const send = (status, type, body) => {
      response.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' });
      response.end(body);
    };
    const json = (status, value) => send(status, 'application/json; charset=utf-8', JSON.stringify(value));
    const local = /^(127\.0\.0\.1|localhost):\d+$/.test(request.headers.host || ''); // 防 DNS 重绑定
    const [, key, kind, name] = request.url.split('?')[0].split('/'); // 不用 new URL：路径是 // 时它会抛错
    if (!local || key !== token) return send(404, 'text/plain; charset=utf-8', '链接已失效，请重新打开面板');
    try {
      if (request.method === 'GET' && !kind) return send(200, 'text/html; charset=utf-8', fs.readFileSync(path.join(__dirname, 'panel.html')));
      if (request.method === 'GET' && kind === 'cover') {
        const album = library.loadAlbums().find((a) => a.slug === name);
        if (!album) return send(404, 'text/plain', '');
        library.ensureCovers(library.loadAlbums()).catch(() => {}); // 缺的一次查完，下面只等这一张
        const covers = await library.ensureCovers([album]);
        return send(200, 'image/png', fs.readFileSync(covers.get(name)));
      }
      if (request.method === 'POST' && kind === 'api' && Object.hasOwn(ACTIONS, name)) {
        const body = await readBody(request);
        if (['state', 'search'].includes(name)) return json(200, await ACTIONS[name](body));
        const task = queue.then(() => ACTIONS[name](body));
        queue = task.catch(() => {});
        return json(200, await task);
      }
      return send(404, 'text/plain', '');
    } catch (error) {
      return json(400, { error: error.rateLimited ? 'iTunes 限流了，过几分钟再试' : message(error) });
    }
  });
}

async function startPanel({ open = !process.env.ALBUM_SKINS_NO_OPEN } = {}) {
  const token = randomBytes(16).toString('hex');
  const server = createPanel(token);
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const url = `http://127.0.0.1:${server.address().port}/${token}/`;
  if (open) execFile({ darwin: 'open', win32: 'explorer' }[process.platform] || 'xdg-open', [url], () => {});
  return url;
}

module.exports = { createPanel, startPanel };
