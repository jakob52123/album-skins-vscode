// 命令行版的专辑库：内置专辑 + 自己加的专辑 + 下载好的封面。VS Code 扩展有自己的存储，两边互不影响。
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const itunes = require('./itunes');
const { decodePng, generate } = require('./palette');
const { fadeCover, paneCover } = require('./cover');

const COVER_SIZE = 800;
const MIN_WIDTH = 640; // Orca 的背景图至少要这么宽
const MAX_ALBUMS = 32; // T3 Code 最多 32 个主题

const home = () => process.env.ALBUM_SKINS_HOME || path.join(os.homedir(), '.album-skins');
const storeFile = () => path.join(home(), 'albums.json');
const coverFile = (slug) => path.join(home(), 'covers', `${slug}.png`);
const paneCoverFile = (slug, mode) => path.join(home(), 'orca-covers', `${slug}-${mode}.png`);

const MODES = ['dark', 'light'];
/** 每个工具要的封面：T3 Code 深浅共用一张，Orca 深浅各一张。 */
const COVERS = {
  t3code: { files: (slug) => [coverFile(slug)], draw: (png) => [fadeCover(png)] },
  orca: { files: (slug) => MODES.map((mode) => paneCoverFile(slug, mode)), draw: (png, album) => MODES.map((mode) => paneCover(png, mode, album[mode]['text-muted'], MIN_WIDTH)) },
};

const loadBuiltin = () => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'albums.json'), 'utf8')).albums;

/** { albums: 自己加的, hidden: 移除的内置专辑 slug, opacity: 上次指定的不透明度, orcaCurrent: Orca 正在用的专辑 slug, t3Themes: 写进 T3 Code 的主题 id } */
function loadStore() {
  let saved = {};
  try {
    saved = JSON.parse(fs.readFileSync(storeFile(), 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error(`专辑库文件读不了：${storeFile()}（${error.message}）`);
  }
  return { albums: [], hidden: [], ...saved };
}

/** 先写临时文件再改名，别人不会读到半截；带上进程号，几个窗口同时写也不会抢同一个临时文件。 */
function write(file, content) {
  const temp = `${file}.${process.pid}.part`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(temp, content);
  fs.renameSync(temp, file);
}

function saveStore(changes) {
  write(storeFile(), `${JSON.stringify({ ...loadStore(), ...changes }, null, 1)}\n`);
}

function loadAlbums() {
  const { albums, hidden } = loadStore();
  return [...loadBuiltin().filter((a) => !hidden.includes(a.slug)), ...albums];
}

/** 按 slug 或专辑名找；找不到、对不上唯一一张都报错。slug 优先：别的专辑可能正好叫这个名字。 */
function findAlbum(albums, query) {
  const text = query.trim().toLowerCase();
  const bySlug = albums.find((a) => a.slug === text);
  if (bySlug) return bySlug;
  const exact = albums.filter((a) => a.title.toLowerCase() === text);
  const hits = exact.length ? exact : albums.filter((a) => a.title.toLowerCase().includes(text));
  if (hits.length === 1) return hits[0];
  throw new Error(hits.length ? `「${query}」对应多张：${hits.map((a) => `${a.title}（${a.slug}）`).join('、')}` : `没有这张专辑：${query}（用 list 看全部，用 add 添加）`);
}

/** 确保这些专辑的封面都在本机。返回这次有没有下载。 */
async function ensureCovers(tool, albums) {
  const { files, draw } = COVERS[tool];
  const missing = albums.filter((a) => !files(a.slug).every((file) => fs.existsSync(file)));
  if (!missing.length) return false;
  const artwork = await itunes.lookupArtwork(missing.map((a) => a.itunesId)); // 一次查完：iTunes 每分钟只让查二十来次
  await Promise.all(missing.map(async (album) => {
    const url = artwork.get(album.itunesId);
    if (!url) throw new Error(`iTunes 没有返回《${album.title}》的封面`);
    const drawn = draw(await itunes.fetchBuffer(itunes.artworkUrl(url, COVER_SIZE, 'png')), album);
    files(album.slug).forEach((file, i) => write(file, drawn[i]));
  }));
  return true;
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
  checkAddable(picked); // 取色期间，别的窗口或命令行可能也加了专辑，重读一遍再写
  saveStore({ albums: [...loadStore().albums, album] });
  return album;
}

function removeAlbum(slug) {
  const { albums, hidden } = loadStore();
  if (loadAlbums().length <= 1) throw new Error('至少要留一张');
  if (albums.some((a) => a.slug === slug)) {
    saveStore({ albums: albums.filter((a) => a.slug !== slug) });
    for (const { files } of Object.values(COVERS)) for (const file of files(slug)) fs.rmSync(file, { force: true });
  } else if (loadAlbums().some((a) => a.slug === slug)) {
    saveStore({ hidden: [...hidden, slug] });
  } else {
    throw new Error(`没有这张专辑：${slug}`);
  }
}

module.exports = { MAX_ALBUMS, loadStore, saveStore, loadAlbums, findAlbum, ensureCovers, addAlbum, removeAlbum, coverFile, paneCoverFile, home };
