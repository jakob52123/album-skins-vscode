#!/usr/bin/env node
// 专辑皮肤命令行：把同一份专辑配色装进不同的工具。
'use strict';
const fs = require('fs');
const path = require('path');
const itunes = require('./lib/itunes');
const library = require('./lib/library');
const { context, refresh, installAll, message } = require('./lib/apply');
const { startPanel } = require('./lib/panel');
const targets = require('./targets');
const { version } = require('./package.json');

const HELP = `专辑皮肤 Album Skins ${version}

  node cli.js ui                            打开网页面板：搜专辑、添加、切换（最省事）
  node cli.js targets                       看支持哪些工具、本机装了哪些
  node cli.js install <工具> [--album 专辑]  装进某个工具（all = 本机所有 T3 Code / Orca）
  node cli.js use <工具> <专辑>              切换专辑（T3 Code、Orca）
  node cli.js uninstall <工具>               卸载
  node cli.js export <工具> <目录>           只生成文件，不安装
  node cli.js list                          列出专辑
  node cli.js add <关键词> [--pick 序号]     搜专辑并添加（歌手、专辑名、歌名都行）
  node cli.js remove <专辑>                  移除一张（内置的也行，搜回来就能恢复）

  --opacity 0.05~0.6   T3 Code 封面不透明度，默认深色 0.30、浅色 0.22`;

function parse(argv) {
  const args = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) { args.push(argv[i]); continue; }
    const [name, inline] = argv[i].slice(2).split('=');
    if (!['album', 'pick', 'opacity', 'help'].includes(name)) throw new Error(`不认识的参数：${argv[i]}`);
    flags[name] = name === 'help' ? true : inline ?? argv[++i];
    if (flags[name] === undefined) throw new Error(`--${name} 后面要跟值`);
  }
  return { args, flags };
}

function need(value, what) {
  if (!value) throw new Error(`缺少${what}，用 --help 看用法`);
  return value;
}

function findTarget(id) {
  const target = targets.find((t) => t.id === need(id, '工具名'));
  if (!target) throw new Error(`不支持「${id}」。可选：${targets.map((t) => t.id).join('、')}`);
  return target;
}

async function main() {
  const { args: [command, first, ...rest], flags } = parse(process.argv.slice(2));
  if (!command || command === 'help' || flags.help) return HELP;
  switch (command) {
    case 'targets':
      return targets.map((t) => `${t.id.padEnd(12)}${t.title.padEnd(18)}${t.detect() ? '已安装' : '没找到'}`).join('\n');
    case 'list':
      return library.loadAlbums().map((a) => `${a.slug.padEnd(22)}${a.artist} · ${a.title}${a.year ? ` ${a.year}` : ''}`).join('\n');
    case 'install': {
      if (first === 'all') return installAll(await context(flags));
      const target = findTarget(first);
      if (!target.detect()) throw new Error(`本机没找到 ${target.title}`);
      return target.install(target.installed ? await context(flags) : {}); // 编辑器装的是扩展，用不到封面
    }
    case 'use': {
      const target = findTarget(first);
      if (!target.use) throw new Error(`${target.title} 不能用命令切换主题，请在它的设置里选`);
      const album = library.findAlbum(library.loadAlbums(), need(rest.join(' '), '专辑名'));
      const shared = await context(flags);
      if (flags.opacity !== undefined) return target.install({ ...shared, album }); // 改了不透明度要重新生成主题
      return target.use(album, shared);
    }
    case 'uninstall':
      return findTarget(first).uninstall();
    case 'export': {
      const dir = path.resolve(need(rest[0], '输出目录'));
      const target = findTarget(first);
      if (fs.existsSync(dir) && fs.readdirSync(dir).length) throw new Error(`${dir} 不是空目录，换一个新目录，免得覆盖里面的文件`);
      target.build(dir, target.installed ? await context(flags) : {});
      return `已生成到 ${dir}`;
    }
    case 'add': {
      const found = (await itunes.search(need([first, ...rest].filter(Boolean).join(' '), '关键词'))).slice(0, 10);
      if (!found.length) return '没搜到';
      const index = flags.pick === undefined ? (found.length === 1 ? 1 : 0) : Number(flags.pick);
      if (!found[index - 1]) {
        return `${found.map((a, i) => `${String(i + 1).padStart(2)}. ${a.artist} · ${a.title}${a.year ? ` ${a.year}` : ''}${a.song ? `（含《${a.song}》）` : ''}`).join('\n')}\n\n加上 --pick 序号 添加其中一张`;
      }
      const album = await library.addAlbum(found[index - 1]);
      return [`已添加《${album.title}》。`, ...await refresh()].join('\n');
    }
    case 'remove': {
      const album = library.findAlbum(library.loadAlbums(), need([first, ...rest].filter(Boolean).join(' '), '专辑名'));
      library.removeAlbum(album.slug);
      return [`已移除《${album.title}》。`, ...await refresh()].join('\n');
    }
    case 'ui':
      return `面板已打开：${await startPanel()}\n用完按 Ctrl+C 关掉。`;
    default:
      throw new Error(`不认识的命令：${command}`);
  }
}

main().then((text) => console.log(text)).catch((error) => {
  console.error(`出错了：${error.rateLimited ? 'iTunes 限流，过几分钟再试' : message(error)}`);
  process.exit(1);
});
