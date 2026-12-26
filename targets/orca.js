// Orca：打成一个纯数据插件（界面主题 + 终端配色 + 封面），用 orca 命令安装。
'use strict';
const fs = require('fs');
const path = require('path');
const { promisify } = require('util');
const execFile = promisify(require('child_process').execFile);
const { rgbaToHex, readable } = require('../lib/color');
const { ensureCovers, home, loadAlbums, loadStore, paneCoverFile, saveStore } = require('../lib/library');
const message = require('../lib/message');
const { buildTheme } = require('../lib/theme');
const { version } = require('../package.json');

const MODES = ['dark', 'light'];
const PLUGIN = 'local.album-skins';
const PANEL = 'local.album-skins-panel';
// 固定 id 的一对主题：用户在 Orca 里只选一次，以后换专辑就换它的内容。
const CURRENT = 'current';
const TITLE = '专辑皮肤';
// Orca 对主题背景图的限制。超了它不报错，plugin validate 也不查，只是不显示，所以这里自己查。
const IMAGE = { maxBytes: 2 * 1024 * 1024, minWidth: 640, minHeight: 360, maxSide: 4096 };

function imageProblem(png) {
  const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)];
  if (png.length > IMAGE.maxBytes) return '超过 2 MB';
  if (width < IMAGE.minWidth || height < IMAGE.minHeight) return `只有 ${width}×${height}，至少要 ${IMAGE.minWidth}×${IMAGE.minHeight}`;
  if (Math.max(width, height) > IMAGE.maxSide) return `${width}×${height}，边长不能超过 ${IMAGE.maxSide}`;
  return null;
}

function appTheme(album, mode) {
  const p = album[mode];
  const { colors, tokenColors } = buildTheme(p, mode, '');
  return {
    schemaVersion: 1, base: mode,
    tokens: {
      '--background': p.bg, '--editor-surface': p.bg, '--foreground': p.text,
      '--card': p['bg-panel'], '--card-foreground': p.text, '--popover': p['bg-panel'], '--popover-foreground': p.text,
      '--primary': p.accent, '--primary-foreground': p['on-accent'],
      '--secondary': p['bg-hover'], '--secondary-foreground': p.text, '--muted': p['tool-bg'], '--muted-foreground': p['text-muted'],
      '--accent': p['bg-selected'], '--accent-foreground': p.text, '--border': p.border, '--input': p.border, '--ring': p.gold,
      '--sidebar': p['bg-panel'], '--sidebar-foreground': p.text, '--sidebar-border': p.border,
      '--tab-active-indicator': p.gold, '--chat-user-message': p['user-bg'], '--chat-code-block': p['tool-bg'],
      '--text-link': readable(p.accent, p.bg, 4.5),
      '--git-decoration-added': colors['gitDecoration.addedResourceForeground'],
      '--git-decoration-modified': colors['gitDecoration.modifiedResourceForeground'],
      '--git-decoration-deleted': colors['gitDecoration.deletedResourceForeground'],
      '--git-decoration-untracked': colors['gitDecoration.untrackedResourceForeground'],
    },
    tokenColors,
    // 图片只从半透明的终端 / 聊天下面透出来，它们自己还会盖一层底色，所以这里不再压不透明度。
    // contain + right：按窗口高度放一张完整的封面、靠右，和 T3 Code 一样大。渐隐已经做进图里（见 lib/cover.js）。
    background: { path: `images/${album.slug}-${mode}.png`, opacity: 1, size: 'contain', position: 'right' },
  };
}

function terminalTheme(album, mode) {
  const { colors } = buildTheme(album[mode], mode, '');
  const background = colors['terminal.background'];
  const terminal = { foreground: colors['terminal.foreground'], background, cursor: colors['terminalCursor.foreground'] };
  for (const name of ['Black', 'Red', 'Green', 'Yellow', 'Blue', 'Magenta', 'Cyan', 'White']) {
    terminal[name.toLowerCase()] = rgbaToHex(colors[`terminal.ansi${name}`], background);
    terminal[`bright${name}`] = rgbaToHex(colors[`terminal.ansiBright${name}`], background);
  }
  return { schemaVersion: 1, mode, terminal };
}

function manifest() {
  // 深色只出现在 Orca 的深色下拉框，浅色只出现在浅色下拉框，所以标题不用再写深浅。
  const entries = (dir) => MODES.map((mode) => ({ id: `${CURRENT}-${mode}`, title: TITLE, path: `${dir}/${CURRENT}-${mode}.json` }));
  return {
    manifestVersion: 2, id: 'album-skins', name: '专辑皮肤 Album Skins', version, execution: 'data',
    description: '把专辑封面变成 Orca 主题，深浅成对，带封面背景。换专辑用专辑皮肤的面板。', license: 'MIT', engines: { orca: '>=1.4.246' },
    contributes: { themes: entries('themes'), terminalThemes: entries('terminal') }, capabilities: [],
  };
}

/** 上次用的那张；没用过，或者已经移除了，就用第一张。 */
function lastAlbum() {
  const albums = loadAlbums();
  return albums.find((a) => a.slug === loadStore().orcaCurrent) ?? albums[0];
}

/** 只放一张专辑（深浅一对）：全放进去的话，Orca 的主题下拉框会被几十条专辑塞满。 */
async function build(dir, album = lastAlbum()) {
  await ensureCovers('orca', [album]);
  for (const sub of ['images', 'themes', 'terminal']) {
    fs.rmSync(path.join(dir, sub), { recursive: true, force: true });
    fs.mkdirSync(path.join(dir, sub), { recursive: true });
  }
  const json = (file, value) => fs.writeFileSync(path.join(dir, file), `${JSON.stringify(value, null, 1)}\n`);
  for (const mode of MODES) {
    const cover = fs.readFileSync(paneCoverFile(album.slug, mode));
    const problem = imageProblem(cover);
    if (problem) throw new Error(`《${album.title}》的封面 Orca 显示不了：${problem}`);
    fs.writeFileSync(path.join(dir, 'images', `${album.slug}-${mode}.png`), cover);
    json(`themes/${CURRENT}-${mode}.json`, appTheme(album, mode));
    json(`terminal/${CURRENT}-${mode}.json`, terminalTheme(album, mode));
  }
  json('orca-plugin.json', manifest());
}

const orca = async (...args) => (await execFile('orca', args, { timeout: 60000 })).stdout;

// 两个插件的目录都要固定：Orca 按来源目录认插件，换了目录就当成换了来源，会要求重新批准。
const pluginDir = () => path.join(home(), 'orca');
const panelDir = () => path.join(home(), 'orca-panel');

async function installPlugin(dir) {
  try {
    await orca('plugin', 'install', dir);
  } catch (error) {
    const approve = `${error.stdout ?? ''}${error.stderr ?? ''}`.match(/--approve \S+/)?.[0];
    throw approve ? new Error(`Orca 要你批准一次，运行 orca plugin install "${dir}" ${approve}`) : error;
  }
}

const ROOT = path.join(__dirname, '..');
const PANEL_SOURCE = path.join(__dirname, 'orca-panel');

/**
 * 侧边栏面板是另一个插件，不能和主题合成一个：换专辑会重装主题，合在一起就把正在干活的面板重启了。
 * 它带代码（联网搜专辑、更新主题），第一次装 Orca 要用户自己批准。
 */
function buildPanel(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, 'app'), { recursive: true });
  fs.copyFileSync(path.join(PANEL_SOURCE, 'worker.mjs'), path.join(dir, 'worker.mjs'));
  fs.copyFileSync(path.join(ROOT, 'lib', 'panel.html'), path.join(dir, 'panel.html'));
  const base = JSON.parse(fs.readFileSync(path.join(PANEL_SOURCE, 'orca-plugin.json'), 'utf8'));
  fs.writeFileSync(path.join(dir, 'orca-plugin.json'), `${JSON.stringify({ ...base, version }, null, 1)}\n`);
  for (const item of ['package.json', 'data/albums.json', 'lib', 'targets']) {
    fs.cpSync(path.join(ROOT, item), path.join(dir, 'app', item), { recursive: true, filter: (file) => !/\.test\.js$|orca-panel$|panel\.html$/.test(file) });
  }
}

/** 面板没装上不影响主题，所以只说明，不抛错。 */
async function installPanel() {
  buildPanel(panelDir());
  try {
    await installPlugin(panelDir());
    return '换专辑：点 Orca 右侧栏的音符图标。';
  } catch (error) {
    return `换专辑用的侧边栏面板还没装上：${message(error)}`;
  }
}

module.exports = {
  id: 'orca', title: 'Orca', appTheme, terminalTheme, imageProblem, build,
  // 只查 PATH：启动一次 orca 命令要近一秒
  detect: () => (process.env.PATH || '').split(path.delimiter).some((dir) => dir
    && ['orca', 'orca.cmd', 'orca.exe'].some((name) => fs.existsSync(path.join(dir, name)))),
  async install(album = lastAlbum()) {
    await this.use(album);
    return '主题已装好。第一次用，要在 Orca 的设置里改两处：\n'
      + '  1. 搜「背景不透明度」，改成 0.75，按回车。不改这一步，封面完全不会出现\n'
      + '  2. 打开「插件」，在专辑皮肤的卡片上点「使用」，深浅一起设好\n'
      + `${await installPanel()}`;
  },
  /** 当前专辑的 slug；没设过返回 null。 */
  current: () => loadStore().orcaCurrent ?? null,
  async use(album) {
    await build(pluginDir(), album);
    await orca('plugin', 'validate', pluginDir());
    await installPlugin(pluginDir());
    saveStore({ orcaCurrent: album.slug }); // 装上了才记
    return `Orca 已换成《${album.title}》。`;
  },
  async uninstall() {
    const { plugins } = JSON.parse(await orca('plugin', 'list', '--json')).result;
    for (const key of [PANEL, PLUGIN]) if (plugins.some((p) => p.pluginKey === key)) await orca('plugin', 'uninstall', key);
    for (const dir of [panelDir(), pluginDir()]) fs.rmSync(dir, { recursive: true, force: true });
    saveStore({ orcaCurrent: undefined });
    return '已从 Orca 卸载专辑皮肤。';
  },
};
