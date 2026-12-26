// 把专辑库装进工具，命令行和网页面板共用。
'use strict';
const { resolveBackgroundOpacity } = require('./background');
const library = require('./library');
const targets = require('../targets');
const { version } = require('../package.json');

const THEMED = targets.filter((t) => t.installed); // 主题文件由本项目写入的工具；编辑器走扩展，不在内

async function context(flags = {}) {
  if (flags.opacity !== undefined) {
    const opacity = Number(flags.opacity);
    if (!(opacity >= 0.05 && opacity <= 0.6)) throw new Error('--opacity 要填 0.05 到 0.6 之间的数字');
    library.saveStore({ opacity });
  }
  const albums = library.loadAlbums();
  const album = flags.album && library.findAlbum(albums, flags.album);
  return {
    albums, album, version, orcaCurrent: library.loadStore().orcaCurrent ?? null, covers: await library.ensureCovers(albums),
    opacity: resolveBackgroundOpacity({ backgroundOpacity: library.loadStore().opacity }),
  };
}

/** 外部命令的报错可能有几十行，只留第一行和要用户执行的那一步。 */
function message(error) {
  const lines = (error.stderr?.toString().trim() || error.message).split('\n');
  return [lines[0], ...lines.slice(1).filter((line) => line.startsWith('Next step: To approve'))].join('\n');
}

function installAll(shared) {
  const found = THEMED.filter((t) => t.detect());
  if (!found.length) throw new Error('本机没找到 T3 Code 或 Orca');
  return found.map((t) => {
    try { return `[${t.title}] ${t.install(shared)}`; } catch (error) { return `[${t.title}] 没装上：${message(error)}`; }
  }).join('\n');
}

/** 专辑库变了以后，同步到已经装过的工具。一个工具失败不影响另一个。 */
async function refresh() {
  const notes = [];
  const installed = THEMED.filter((t) => {
    try { return t.installed(); } catch (error) { notes.push(`${t.title} 没同步上：${message(error)}`); return false; }
  });
  if (!installed.length) return notes;
  let shared;
  try { shared = await context(); } catch (error) { // 专辑库已经改好了，这里只报同步失败，不能让整个操作看起来没成
    return [...notes, `${installed.map((t) => t.title).join('、')} 没同步上：${error.rateLimited ? 'iTunes 限流了，过几分钟再试' : message(error)}`];
  }
  return [...notes, ...installed.map((t) => {
    try { t.install(shared); return `${t.title} 已同步。`; } catch (error) { return `${t.title} 没同步上：${message(error)}`; }
  })];
}

module.exports = { context, installAll, message, refresh };
