// Orca：打成一个纯数据插件（界面主题 + 终端配色 + 封面），用 orca 命令安装。
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { rgbaToHex, readable } = require('../lib/color');
const { home, loadStore, paneCoverFile, saveStore } = require('../lib/library');
const { buildTheme } = require('../lib/theme');

const MODES = ['dark', 'light'];
const PLUGIN = 'local.album-skins';
// 固定 id 的一对主题：用户在 Orca 里只选一次，以后换专辑就换它的内容。
const CURRENT = 'current';
const CURRENT_NAME = '专辑皮肤 · 当前专辑';
// Orca 对主题背景图的限制。超了它不报错，plugin validate 也不查，只是不显示，所以这里自己查。
const IMAGE = { maxBytes: 2 * 1024 * 1024, minWidth: 640, minHeight: 360, maxSide: 4096 };
const MAX_TOTAL_BYTES = 50 * 1024 * 1024; // 整个插件的上限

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
    // 封面在画布里的位置已经按聊天栏排好（见 lib/cover.js 的 paneCover），这里铺满即可。
    background: { path: `images/${album.slug}-${mode}.png`, opacity: 1, size: 'cover', position: 'center' },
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

function manifest(albums, version) {
  const named = [{ slug: CURRENT, name: CURRENT_NAME }, ...albums.map((a) => ({ slug: a.slug, name: `${a.artist} · ${a.title}` }))];
  const entries = (dir) => named.flatMap(({ slug, name }) => MODES.map((mode) => ({
    id: `${slug}-${mode}`, title: `${name}（${mode === 'dark' ? '深' : '浅'}）`, path: `${dir}/${slug}-${mode}.json`,
  })));
  return {
    manifestVersion: 2, id: 'album-skins', name: '专辑皮肤 Album Skins', version, execution: 'data',
    description: '把专辑封面变成 Orca 主题，深浅各一套，带封面背景。', license: 'MIT', engines: { orca: '>=1.4.246' },
    contributes: { themes: entries('themes'), terminalThemes: entries('terminal') }, capabilities: [],
  };
}

function build(dir, { albums, orcaCurrent, version }) {
  for (const sub of ['images', 'themes', 'terminal']) {
    fs.rmSync(path.join(dir, sub), { recursive: true, force: true });
    fs.mkdirSync(path.join(dir, sub), { recursive: true });
  }
  const json = (file, value) => fs.writeFileSync(path.join(dir, file), `${JSON.stringify(value, null, 1)}\n`);
  const themes = (slug, album) => {
    for (const mode of MODES) {
      json(`themes/${slug}-${mode}.json`, appTheme(album, mode));
      json(`terminal/${slug}-${mode}.json`, terminalTheme(album, mode));
    }
  };
  let total = 0;
  for (const album of albums) {
    for (const mode of MODES) {
      const cover = fs.readFileSync(paneCoverFile(album.slug, mode));
      const problem = imageProblem(cover);
      if (problem) throw new Error(`《${album.title}》的封面 Orca 显示不了：${problem}`);
      fs.writeFileSync(path.join(dir, 'images', `${album.slug}-${mode}.png`), cover);
      total += cover.length;
    }
    themes(album.slug, album);
  }
  themes(CURRENT, albums.find((a) => a.slug === orcaCurrent) ?? albums[0]);
  if (total > MAX_TOTAL_BYTES * 0.95) throw new Error('封面加起来超过 Orca 的 50 MB 上限，请移除几张专辑');
  json('orca-plugin.json', manifest(albums, version));
}

const orca = (...args) => execFileSync('orca', args, { encoding: 'utf8', stdio: 'pipe' });

const pluginDir = () => path.join(home(), 'orca');
const realpath = (file) => { try { return fs.realpathSync(file); } catch { return path.resolve(file); } };

/** 以 Orca 自己的插件列表为准；来源目录也要对得上，别把另一个专辑库装的认成自己的。 */
function isInstalled(listJson, dir) {
  const plugin = JSON.parse(listJson).result.plugins.find((p) => p.pluginKey === PLUGIN);
  return Boolean(plugin?.source?.reference) && realpath(plugin.source.reference) === realpath(dir);
}

// 只查 PATH：启动一次 orca 命令要近一秒，面板每次刷新都会问。
const detect = () => (process.env.PATH || '').split(path.delimiter).some((dir) => dir
  && ['orca', 'orca.cmd', 'orca.exe'].some((name) => fs.existsSync(path.join(dir, name))));

/** 查不到就抛错，不能当成没装：那样增删专辑时会悄悄不同步。 */
function installed() {
  if (!detect()) return false;
  let list;
  try { list = orca('plugin', 'list', '--json'); } catch { throw new Error('查不到 Orca 的插件列表，请确认 Orca 正在运行'); }
  return isInstalled(list, pluginDir());
}

function sync(context) {
  // 目录要固定：Orca 按来源目录认插件，换了目录就当成换了来源，更新时会要求重新批准。
  build(pluginDir(), context);
  orca('plugin', 'validate', pluginDir());
  orca('plugin', 'install', pluginDir());
}

module.exports = {
  id: 'orca', title: 'Orca', appTheme, terminalTheme, imageProblem, build, isInstalled, installed, detect,
  install(context) {
    if (context.album) this.use(context.album, context);
    else sync(context);
    return '插件已装好。第一次用，要在 Orca 的设置里手动做两步：\n'
      + '  1. 搜「背景不透明度」，从 1 改成 0.75。不改这一步，封面完全不会出现\n'
      + `  2. 界面主题和终端配色都选「${CURRENT_NAME}」，深浅各选一次。以后换专辑就不用再进设置`;
  },
  /** 当前专辑的 slug；没设过返回 null。装没装由调用方先问 installed()，免得重复查插件列表。 */
  current: () => loadStore().orcaCurrent ?? null,
  /** 把「当前专辑」换成这一张。 */
  use(album, context) {
    const previous = loadStore().orcaCurrent;
    saveStore({ orcaCurrent: album.slug });
    try {
      sync({ ...context, orcaCurrent: album.slug });
    } catch (error) {
      saveStore({ orcaCurrent: previous });
      throw error;
    }
    return `Orca 的「当前专辑」已换成《${album.title}》。没变化的话，先在 Orca 设置里把界面主题和终端配色选成「${CURRENT_NAME}」。`;
  },
  uninstall() {
    orca('plugin', 'uninstall', PLUGIN);
    fs.rmSync(pluginDir(), { recursive: true, force: true });
    return '已从 Orca 卸载专辑皮肤。';
  },
};
