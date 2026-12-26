// 网页版面板，给没有侧边栏接口的工具用。只监听 127.0.0.1，每次启动换一个随机口令，别的网页和局域网里的设备都调不到。
'use strict';
const { randomBytes } = require('crypto');
const { execFile } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { ACTIONS, run } = require('./panel-actions');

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

function createPanel(token, tool) {
  return http.createServer(async (request, response) => {
    const send = (status, type, body) => {
      response.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' });
      response.end(body);
    };
    const local = /^(127\.0\.0\.1|localhost):\d+$/.test(request.headers.host || ''); // 防 DNS 重绑定
    const [, key, kind, name] = request.url.split('?')[0].split('/'); // 不用 new URL：路径是 // 时它会抛错
    if (!local || key !== token) return send(404, 'text/plain', '链接已失效，请重新打开面板');
    if (request.method === 'GET' && !kind) return send(200, 'text/html', fs.readFileSync(path.join(__dirname, 'panel.html')));
    if (request.method !== 'POST' || kind !== 'api' || !Object.hasOwn(ACTIONS, name)) return send(404, 'text/plain', '');
    const body = await readBody(request).catch(() => null);
    return send(200, 'application/json', JSON.stringify(body ? await run(name, body, tool) : { error: '请求格式不对' }));
  });
}

async function startPanel(tool) {
  const token = randomBytes(16).toString('hex');
  const server = createPanel(token, tool);
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const url = `http://127.0.0.1:${server.address().port}/${token}/`;
  if (!process.env.ALBUM_SKINS_NO_OPEN) execFile({ darwin: 'open', win32: 'explorer' }[process.platform] || 'xdg-open', [url], () => {});
  return url;
}

module.exports = { createPanel, startPanel };
