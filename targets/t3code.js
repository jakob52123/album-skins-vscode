// T3 Code：每张专辑一个主题文件（深浅合一）+ 同名封面，放进 ~/.t3/userdata/themes/，应用会自动读到。
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { promisify } = require('util');
const execFile = promisify(require('child_process').execFile);
const { DEFAULT_OPACITY, resolveBackgroundOpacity } = require('../lib/background');
const { rgb, readable } = require('../lib/color');
const { coverFile, ensureCovers, loadAlbums, loadStore, saveStore } = require('../lib/library');
const { buildTheme } = require('../lib/theme');

const PREFIX = 'album-';
const MAX_THEMES = 32;
const base = () => process.env.T3CODE_HOME || path.join(os.homedir(), '.t3');
const themesDir = () => path.join(base(), 'userdata', 'themes');
const themeId = (album) => `${PREFIX}${album.slug}`;

function t3(...args) {
  const local = path.join(base(), 'bin', 't3');
  return execFile(fs.existsSync(local) ? local : 't3', args, { timeout: 30000 });
}

function colors(p, mode) {
  const panel = p['bg-panel'];
  const tool = p['tool-bg'];
  const error = readable(p.terracotta, p.bg, 4.5);
  const warning = readable(p.gold, p.bg, 4.5);
  return {
    canvas: p.bg, chrome: panel, toolbar: panel, toolbarForeground: p.text, toolbarBorder: p.border,
    toolbarControl: tool, toolbarControlForeground: p.text, toolbarControlHover: p['bg-hover'],
    surface: tool, surfaceRaised: panel, surfaceOverlay: panel,
    text: p.text, textMuted: p['text-muted'], border: p.border, input: p.border, focus: p.gold,
    accent: p.accent, accentForeground: p['on-accent'],
    secondary: p['bg-hover'], secondaryForeground: p.text, muted: panel, mutedForeground: p['text-muted'],
    placeholder: p['text-dim'], secondaryLabel: p['text-muted'], iconMuted: p['text-muted'],
    error, errorForeground: error, errorSurface: tool, warning, warningForeground: warning, warningSurface: tool,
    update: p.accent, updateForeground: readable(p.accent, p.bg, 4.5), updateSurface: tool,
    accentSurface: p['bg-selected'], accentSurfaceForeground: p.text,
    messageSurface: p['user-bg'], messageForeground: p.text, codeBackground: tool, codeForeground: p.text,
    sidebar: panel, sidebarForeground: p.text, sidebarMutedForeground: p['text-muted'], sidebarControlSurface: tool,
    sidebarRowHover: p['bg-hover'], sidebarRowActive: p['bg-selected'], sidebarRowSelected: p['bg-selected'], sidebarBorder: p.border,
    terminalBackground: p.bg, terminalForeground: p.text, terminalCursor: p.gold,
    terminalSelection: buildTheme(p, mode, '').colors['terminal.selectionBackground'],
  };
}

/** 封面上盖一层底色，等效于把封面调到指定不透明度。 */
function css(album, opacity) {
  return ['dark', 'light'].map((mode) => {
    const { bg } = album[mode];
    const veil = `rgba(${rgb(bg).map((v) => Math.round(v * 255)).join(',')},${+(1 - opacity[mode]).toFixed(3)})`;
    return `${mode === 'dark' ? '.dark' : ':root:not(.dark)'} [data-workspace-area="conversation"]{background:`
      + `linear-gradient(${veil},${veil}),var(--theme-background-image) right center / auto 100% no-repeat ${bg} !important}`;
  }).join('\n');
}

function theme(album, opacity = DEFAULT_OPACITY) {
  return {
    version: 1, name: `${album.artist} · ${album.title}`.slice(0, 48), appearance: 'dark',
    canvas: album.dark.bg, accent: album.dark.accent,
    colors: colors(album.dark, 'dark'), variants: { light: colors(album.light, 'light') }, css: css(album, opacity),
  };
}

/** 本工具写过的主题 id。只认这份记录，不按文件名猜：用户自己的主题也可能叫 album-xxx。 */
const owned = () => loadStore().t3Themes ?? [];

function removeThemes(ids) {
  for (const id of ids) for (const ext of ['json', 'png']) fs.rmSync(path.join(themesDir(), `${id}.${ext}`), { force: true });
}

function writeThemes(dir, albums) {
  const opacity = resolveBackgroundOpacity({ backgroundOpacity: loadStore().opacity });
  fs.mkdirSync(dir, { recursive: true });
  for (const album of albums) {
    fs.copyFileSync(coverFile(album.slug), path.join(dir, `${themeId(album)}.png`));
    const file = path.join(dir, `${themeId(album)}.json`);
    fs.writeFileSync(`${file}.part`, `${JSON.stringify(theme(album, opacity), null, 1)}\n`);
    fs.renameSync(`${file}.part`, file);
  }
}

/** 当前用的是哪张专辑（slug）；没用专辑主题时为 null。直接读设置文件：t3 命令每次启动要一秒多。 */
function current() {
  try {
    const { defaultTheme } = JSON.parse(fs.readFileSync(path.join(base(), 'userdata', 'settings.json'), 'utf8'));
    return owned().includes(defaultTheme) ? defaultTheme.slice(PREFIX.length) : null;
  } catch {
    return null;
  }
}

function checkRoom(ids) {
  if (!fs.existsSync(themesDir())) return;
  const mine = new Set([...owned(), ...ids]);
  const others = fs.readdirSync(themesDir()).filter((f) => f.endsWith('.json') && !mine.has(path.parse(f).name)).length;
  const extra = others + ids.length - MAX_THEMES;
  if (extra > 0) throw new Error(`T3 Code 最多 ${MAX_THEMES} 个主题，你还有 ${others} 个别的主题，请先移除 ${extra} 张专辑`);
}

async function set(album) {
  await t3('theme', 'set', themeId(album));
  return `T3 Code 已换成《${album.title}》。`;
}

module.exports = {
  id: 't3code', title: 'T3 Code', theme, current,
  detect: () => fs.existsSync(path.join(base(), 'userdata')),
  async build(dir) {
    const albums = loadAlbums();
    await ensureCovers('t3code', albums);
    writeThemes(dir, albums);
  },
  async install(album) {
    let albums;
    let ids;
    do { // 下载封面要一会儿，期间别处可能加减过专辑，所以下完再读一遍
      albums = loadAlbums();
      const using = current(); // 正在用的那张即使移除了也留着，等换下一张再清
      ids = [...new Set([...albums.map(themeId), ...(using ? [PREFIX + using] : [])])];
      checkRoom(ids);
    } while (await ensureCovers('t3code', albums));
    removeThemes(owned().filter((id) => !ids.includes(id)));
    saveStore({ t3Themes: ids }); // 先记下再写文件，中途失败也能卸载干净
    writeThemes(themesDir(), albums);
    return album ? set(album) : '主题已装好。运行 node cli.js ui 换专辑，或在 T3 Code 的「设置 → 外观」里选。';
  },
  /** 专辑库变了以后，让主题列表跟上。 */
  async sync() {
    if (owned().some((id) => fs.existsSync(path.join(themesDir(), `${id}.json`)))) await this.install();
  },
  use(album) {
    return fs.existsSync(path.join(themesDir(), `${themeId(album)}.json`)) ? set(album) : this.install(album); // 刚加的专辑还没有主题文件
  },
  async uninstall() {
    let note = '';
    if (current()) {
      try { await t3('theme', 'clear'); } catch { note = '但没能把 T3 Code 切回默认主题，请在它的「设置 → 外观」里重选一个。'; }
    }
    removeThemes(owned());
    saveStore({ t3Themes: [] });
    return `已移除 T3 Code 里的专辑主题。${note}`;
  },
};
