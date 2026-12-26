// 命令行版的专辑库：内置专辑 + 自己加的专辑 + 下载好的封面。VS Code 扩展有自己的存储，两边互不影响。
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const itunes = require('./itunes');
const { decodePng, generate } = require('./palette');
const { fadeCover, paneCover } = require('./cover');

const COVER_SIZE = 800;
const MIN_WIDTH = 640;
const MAX_ALBUMS = 31; // Orca 一个插件最多 64 个主题：每张深浅各一，再留一对给「当前专辑」。T3 Code 最多 32 个

const home = () => process.env.ALBUM_SKINS_HOME || path.join(os.homedir(), '.album-skins');
const storeFile = () => path.join(home(), 'albums.json');
const coverFile = (slug) => path.join(home(), 'covers', `${slug}.png`);
/** Orca 专用的封面，mode 为 dark / light。 */
const paneCoverFile = (slug, mode) => path.join(home(), 'pane-covers', `${slug}-${mode}.png`);
const coverFiles = (slug) => [coverFile(slug), paneCoverFile(slug, 'dark'), paneCoverFile(slug, 'light')];

const loadBuiltin = () => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'albums.json'), 'utf8')).albums;

/** { albums: 自己加的, hidden: 移除的内置专辑 slug, opacity: 上次指定的不透明度, orcaCurrent: Orca「当前专辑」的 slug, t3Themes: 写进 T3 Code 的主题 id } */
function loadStore() {
  let saved = {};
  try {
    saved = JSON.parse(fs.readFileSync(storeFile(), 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error(`专辑库文件读不了：${storeFile()}（${error.message}）`);
  }
  return { albums: [], hidden: [], ...saved };
}

function saveStore(changes) {
  fs.mkdirSync(home(), { recursive: true });
  const file = storeFile();
  fs.writeFileSync(`${file}.part`, `${JSON.stringify({ ...loadStore(), ...changes }, null, 1)}\n`);
  fs.renameSync(`${file}.part`, file);
}

function loadAlbums() {
  const { albums, hidden } = loadStore();
  return [...loadBuiltin().filter((a) => !hidden.includes(a.slug)), ...albums];
}

/** 按 slug 或专辑名找；找不到、对不上唯一一张都报错。 */
function findAlbum(albums, query) {
  const text = query.trim().toLowerCase();
  const exact = albums.filter((a) => [a.slug, a.title.toLowerCase()].includes(text));
  const hits = exact.length ? exact : albums.filter((a) => a.title.toLowerCase().includes(text));
  if (hits.length === 1) return hits[0];
  throw new Error(hits.length ? `「${query}」对应多张：${hits.map((a) => a.title).join('、')}` : `没有这张专辑：${query}（用 list 看全部，用 add 添加）`);
}

function writeCover(file, png) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.part`, png);
  fs.renameSync(`${file}.part`, file);
}

async function prepareCover(album, lookup) {
  const url = (await lookup).get(album.itunesId);
  if (!url) throw new Error(`iTunes 没有返回《${album.title}》的封面`);
  const png = await itunes.fetchBuffer(itunes.artworkUrl(url, COVER_SIZE, 'png'));
  writeCover(coverFile(album.slug), fadeCover(png, MIN_WIDTH));
  for (const mode of ['dark', 'light']) writeCover(paneCoverFile(album.slug, mode), paneCover(png, mode));
}

const pending = new Map(); // slug → 正在准备的封面，同时来的请求共用

/** 确保渐隐封面和 Orca 专用封面都在本机，返回 slug → 渐隐封面路径。 */
async function ensureCovers(albums) {
  const missing = albums.filter((a) => !pending.has(a.slug) && !coverFiles(a.slug).every((file) => fs.existsSync(file)));
  if (missing.length) {
    const lookup = itunes.lookupArtwork(missing.map((a) => a.itunesId)); // 一次查完：iTunes 每分钟只让查二十来次
    for (const album of missing) pending.set(album.slug, prepareCover(album, lookup).finally(() => pending.delete(album.slug)));
  }
  await Promise.all(albums.map((a) => pending.get(a.slug)));
  return new Map(albums.map((a) => [a.slug, coverFile(a.slug)]));
}

function checkAddable(picked) {
  const albums = loadAlbums();
  if (albums.some((a) => a.itunesId === picked.itunesId)) throw new Error(`《${picked.title}》已经在列表里了`);
  if (albums.length >= MAX_ALBUMS) throw new Error(`最多 ${MAX_ALBUMS} 张，先移除一张`);
}

async function addAlbum(picked) {
  checkAddable(picked);
  const builtin = loadBuiltin().find((a) => a.itunesId === picked.itunesId);
  if (builtin) { // 之前移除过的内置专辑：直接恢复手调的配色
    saveStore({ hidden: loadStore().hidden.filter((slug) => slug !== builtin.slug) });
    return builtin;
  }
  const { pixels } = decodePng(await itunes.fetchBuffer(itunes.artworkUrl(picked.artwork, 32, 'png')));
  const album = {
    slug: `c-${picked.itunesId}`, title: picked.title, artist: picked.artist, year: picked.year, itunesId: picked.itunesId, ...generate(pixels),
  };
  await ensureCovers([album]); // 封面下不来就不算添加成功
  checkAddable(picked); // 下载期间，别的窗口或命令行可能也加了专辑，重读一遍再写
  saveStore({ albums: [...loadStore().albums, album] });
  return album;
}

function removeAlbum(slug) {
  const { albums, hidden } = loadStore();
  if (loadAlbums().length <= 1) throw new Error('至少要留一张');
  if (albums.some((a) => a.slug === slug)) {
    saveStore({ albums: albums.filter((a) => a.slug !== slug) });
    for (const file of coverFiles(slug)) fs.rmSync(file, { force: true });
  } else if (loadAlbums().some((a) => a.slug === slug)) {
    saveStore({ hidden: [...hidden, slug] });
  } else {
    throw new Error(`没有这张专辑：${slug}`);
  }
}

module.exports = { MAX_ALBUMS, loadStore, saveStore, loadAlbums, findAlbum, ensureCovers, addAlbum, removeAlbum, coverFile, paneCoverFile, home };
