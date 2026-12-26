// T3 Code：每张专辑一个主题文件（深浅合一）+ 同名封面，放进 ~/.t3/userdata/themes/，应用会自动读到。
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { DEFAULT_OPACITY } = require('../lib/background');
const { rgb, readable } = require('../lib/color');
const { loadStore, saveStore } = require('../lib/library');
const { buildTheme } = require('../lib/theme');

const PREFIX = 'album-';
const MAX_THEMES = 32;
const base = () => process.env.T3CODE_HOME || path.join(os.homedir(), '.t3');
const themesDir = () => path.join(base(), 'userdata', 'themes');
const themeId = (album) => `${PREFIX}${album.slug}`;

function cli() {
  const local = path.join(base(), 'bin', 't3');
  return fs.existsSync(local) ? local : 't3';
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

function build(dir, { albums, covers, opacity }) {
  fs.mkdirSync(dir, { recursive: true });
  for (const album of albums) {
    fs.copyFileSync(covers.get(album.slug), path.join(dir, `${themeId(album)}.png`));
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

function checkRoom(dir, albums) {
  if (!fs.existsSync(dir)) return;
  const mine = new Set([...owned(), ...albums.map(themeId)]);
  const others = fs.readdirSync(dir).filter((f) => f.endsWith('.json') && !mine.has(path.parse(f).name)).length;
  if (others + albums.length > MAX_THEMES) throw new Error(`T3 Code 最多 ${MAX_THEMES} 个主题，你还有 ${others} 个别的主题，请先移除 ${others + albums.length - MAX_THEMES} 张专辑`);
}

module.exports = {
  id: 't3code', title: 'T3 Code', theme, build, current,
  detect: () => fs.existsSync(path.join(base(), 'userdata')),
  installed: () => owned().some((id) => fs.existsSync(path.join(themesDir(), `${id}.json`))),
  install(context) {
    checkRoom(themesDir(), context.albums);
    const using = current();
    if (using && !context.albums.some((a) => a.slug === using)) execFileSync(cli(), ['theme', 'clear'], { stdio: 'pipe' });
    const ids = context.albums.map(themeId);
    removeThemes(owned().filter((id) => !ids.includes(id)));
    saveStore({ t3Themes: ids }); // 先记下再写文件，中途失败也能卸载干净
    build(themesDir(), context);
    if (context.album) return this.use(context.album);
    return '主题已装好。用 use t3code <专辑> 切换，或在 T3 Code 的「设置 → 外观」里选。';
  },
  use(album) {
    execFileSync(cli(), ['theme', 'set', themeId(album)], { stdio: 'pipe' });
    return `T3 Code 已切到《${album.title}》。`;
  },
  uninstall() {
    let note = '';
    if (current()) {
      try { execFileSync(cli(), ['theme', 'clear'], { stdio: 'pipe' }); } catch { note = '但没能把 T3 Code 切回默认主题，请在它的「设置 → 外观」里重选一个。'; }
    }
    removeThemes(owned());
    saveStore({ t3Themes: [] });
    return `已移除 T3 Code 里的专辑主题。${note}`;
  },
};
