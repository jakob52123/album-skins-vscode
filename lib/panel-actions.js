// 面板的动作：看状态、搜专辑、换专辑、移除。页面在 panel.html。
// 一个面板只管一个工具：Orca 的在它自己的侧边栏里，T3 Code 没有侧边栏接口，用网页。
'use strict';
const fs = require('fs');
const path = require('path');
const itunes = require('./itunes');
const library = require('./library');
const message = require('./message');

const THUMB_SIZE = 240; // 一次搜索 12 张要能装进 Orca 单次 1 MB 的上限
const RESULTS = 12;
const thumbFile = (slug) => path.join(library.home(), 'thumbs', `${slug}.jpg`);
const dataUrl = (jpg) => `data:image/jpeg;base64,${jpg.toString('base64')}`;
const find = (itunesId) => library.loadAlbums().find((a) => a.itunesId === itunesId);

/** 新加的排最前。bg 是深浅两种底色，页面用它判断主题启用了没有。 */
function state(tool) {
  const albums = library.loadAlbums().reverse();
  const current = tool.current();
  return {
    using: albums.find((a) => a.slug === current)?.itunesId ?? null,
    albums: albums.map(({ title, artist, itunesId, light, dark }) => ({ title, artist, itunesId, bg: [dark.bg, light.bg] })),
  };
}

/** 搜索结果里的专辑要先进专辑库。封面地址只认 Apple 的图床，不让页面指使后台去下载任意网址。 */
async function add(album) {
  if (!Number.isInteger(album.itunesId) || typeof album.title !== 'string' || typeof album.artist !== 'string' || !/^https:\/\/[a-z0-9.-]+\.mzstatic\.com\//.test(album.artwork)) throw new Error('这张专辑已经不在了，搜它可以加回来');
  return library.addAlbum(album);
}

async function downloadThumbs(albums) {
  const artwork = await itunes.lookupArtwork(albums.map((a) => a.itunesId));
  fs.mkdirSync(path.dirname(thumbFile('')), { recursive: true });
  await Promise.allSettled(albums.map(async (a) => itunes.download(itunes.artworkUrl(artwork.get(a.itunesId), THUMB_SIZE), thumbFile(a.slug))));
}

const ACTIONS = {
  state: async (input, tool) => state(tool),

  /** 封面小图：第一次从 iTunes 下载，之后读本机。返回 { itunesId: data URL }，下不来的不返回，页面会显示色块。 */
  async thumbs({ ids }) {
    const albums = library.loadAlbums().filter((a) => ids.includes(a.itunesId));
    const missing = albums.filter((a) => !fs.existsSync(thumbFile(a.slug)));
    if (missing.length) await downloadThumbs(missing).catch(() => {}); // 断网时，本机已有的照样显示
    return Object.fromEntries(albums.filter((a) => fs.existsSync(thumbFile(a.slug))).map((a) => [a.itunesId, dataUrl(fs.readFileSync(thumbFile(a.slug)))]));
  },

  async search({ term }) {
    const albums = (await itunes.search(String(term))).slice(0, RESULTS);
    return Promise.all(albums.map(async (album) => ({
      ...album, thumb: await itunes.fetchBuffer(itunes.artworkUrl(album.artwork, THUMB_SIZE)).then(dataUrl, () => ''),
    })));
  },

  /** 换成这张专辑；库里没有就先加进去。 */
  async use(album, tool) {
    await tool.use(find(album.itunesId) ?? await add(album));
    return state(tool);
  },

  async remove({ itunesId }, tool) {
    const album = find(itunesId);
    if (album) {
      library.removeAlbum(album.slug);
      fs.rmSync(thumbFile(album.slug), { force: true });
    }
    await tool.sync?.();
    return state(tool);
  },
};

const WRITES = new Set(['use', 'remove']);
let queue = Promise.resolve(); // 会改文件的动作排队，连着点几张时最后点的生效

/** 执行一个动作，tool 是这个面板管的工具。出错时返回 { error } 而不抛出：Orca 只把错误码传给页面，中文说明会丢。 */
async function run(name, input, tool) {
  try {
    if (!WRITES.has(name)) return await ACTIONS[name](input, tool);
    const task = queue.then(() => ACTIONS[name](input, tool));
    queue = task.catch(() => {});
    return await task;
  } catch (error) {
    return { error: message(error) };
  }
}

module.exports = { ACTIONS, run };
