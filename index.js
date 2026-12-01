// 酷我音乐 / Kuwo Music — a MyGo Music source plugin.
//
// Which host answers what (checked 2026-11-17):
//   www.kuwo.cn/search/searchMusicBykeyWord  search (music / album / artist)
//   wapi.kuwo.cn/api/www/*                   playlist, chart (bang), album,
//                                            artist info and songs
//   wapi.kuwo.cn/api/v1/www/music/playUrl    the play url
//   search.kuwo.cn/r.s                       playlist search and artist bio
//   m.kuwo.cn/newh5/singles/songinfoandlrc   lyrics
//   hotword.kuwo.cn                          hot searches
//
// The trap: www.kuwo.cn/api/www/* answers {"success":false,"message":"The
// request is illegal!"}. The web app talks to wapi.kuwo.cn/api/www instead,
// with a reqId the page makes itself — a plain uuid, no signature and no
// login. Any absolute path below stays on the host that answers it.

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const WAPI = "https://wapi.kuwo.cn/api/www";
const WPLAY = "https://wapi.kuwo.cn/api/v1/www";
const MSEARCH = "https://www.kuwo.cn/search/searchMusicBykeyWord";
const OLDSEARCH = "http://search.kuwo.cn/r.s";
const ANTI = "http://antiserver.kuwo.cn/anti.s";
const LYRICS = "https://m.kuwo.cn/newh5/singles/songinfoandlrc";
const HOTWORDS = "http://hotword.kuwo.cn/hotword.s";
const PAGE = 30;

const t = host.t;
const fail = (code, message) => {
  const e = new Error(message || code);
  e.code = code;
  return e;
};

// ---------------------------------------------------------------- fetch

// The web API wants a reqId. Any uuid is taken — the server only echoes it
// back, and checks nothing else about it.
function uuid() {
  const hex = () => Math.floor(Math.random() * 16).toString(16);
  let s = "";
  for (let i = 0; i < 32; i++) s += hex();
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-4${s.slice(13, 16)}-a${s.slice(17, 20)}-${s.slice(20, 32)}`;
}

function timeout() {
  try {
    return typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined;
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------- cookie

// One Cookie header, the way the site's own pages send it. Kept in storage so
// a scan lasts across restarts; the setting is the way in when the window
// can't be shown or the scan keeps failing.
const COOKIE_KEY = "cookie";
let cookieMemo;
// After signing out the cookie in Settings is not to be picked up again this
// run; the next start clears it.
let skipSetting = false;

function cookieOf() {
  if (cookieMemo === undefined) {
    let stored = "";
    try {
      stored = typeof host !== "undefined" && host.storage ? host.storage.get(COOKIE_KEY) || "" : "";
    } catch {
      stored = "";
    }
    stored = String(stored).trim();
    if (!stored && !skipSetting && typeof host !== "undefined" && host.setting) {
      stored = String(host.setting("cookie") || "").trim();
    }
    cookieMemo = stored;
  }
  return cookieMemo;
}

function saveCookie(cookie) {
  cookieMemo = String(cookie || "").trim();
  skipSetting = false;
  if (!cookieMemo) return;
  try {
    if (typeof host !== "undefined" && host.storage) host.storage.set(COOKIE_KEY, cookieMemo);
  } catch {
    // 存不下就只留这一次会话的
  }
}

function clearCookie() {
  cookieMemo = "";
  try {
    if (typeof host !== "undefined" && host.storage) host.storage.remove(COOKIE_KEY);
  } catch {
    // 本来就没有
  }
}

function cookieValue(cookie, name) {
  const m = String(cookie || "").match(new RegExp("(?:^|;\\s*)" + name + "=([^;]*)"));
  return m ? m[1] : "";
}

async function request(url, headers) {
  const cookie = cookieOf();
  const init = {
    headers: {
      "User-Agent": UA,
      Referer: "https://www.kuwo.cn/",
      ...(cookie ? { Cookie: cookie } : {}),
      ...(headers || {}),
    },
  };
  const signal = timeout();
  if (signal) init.signal = signal;
  const res = await fetch(url, init);
  const text = await res.text();
  // Kuwo answers upstream failures with a 503 page; asking again is the only
  // cure, so fail fast instead of parsing it as JSON.
  if (res.status >= 400) throw fail("unavailable", t("Kuwo did not answer"));
  return text;
}

// Kuwo's old r.s answers single quoted objects unless mobi=1 is sent, so parse
// leniently as a last resort.
function parse(text) {
  const s = String(text || "").trim();
  if (!s) return null;
  try {
    return JSON.parse(s);
  } catch {}
  try {
    return JSON.parse(
      s
        .replace(/([{,]\s*)'([^']*)'\s*:/g, '$1"$2":')
        .replace(/(:\s*)'([^']*)'/g, '$1"$2"')
        .replace(/([{,]\s*)'([^']*)'/g, '$1"$2"')
    );
  } catch {}
  return null;
}

async function getJSON(url) {
  const d = parse(await request(url));
  if (!d) throw fail("unavailable", t("Kuwo did not answer"));
  return d;
}

// Kuwo drops a request now and then; one more ask usually gets through.
async function once(fn, attempts) {
  let last;
  for (let i = 0; i < (attempts || 2); i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

// Every wapi call carries the same trailer; only the path and its own
// parameters change.
function wapi(path, params) {
  const tail = `httpsStatus=1&reqId=${uuid()}&plat=web_www&from=`;
  const query = Object.keys(params || {})
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(params[k])}`)
    .join("&");
  return getJSON(`${WAPI}/${path}?${query}${query ? "&" : ""}${tail}`);
}

// ---------------------------------------------------------------- helpers

function htmlDecode(s) {
  return String(s == null ? "" : s)
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function ms(v) {
  const n = Number(v);
  if (!isFinite(n) || n <= 0) return 0;
  return n < 10000 ? Math.round(n * 1000) : Math.round(n);
}

// Covers come as a whole URL or a path that starts with the width they were
// made at ("120/s4s18/18/1943829557.jpg"). Rebuild around {size}, the
// placeholder the app fills with 40 or 600 pixels. Playlist covers keep their
// own size in the file name and are left alone — rewriting the folder in them
// only earns a 503.
function image(path, kind) {
  if (!path) return "";
  const p = String(path).trim();
  if (/^https?:/.test(p)) {
    const u = p.replace(/^http:/, "https:");
    const known = u.match(/^(https:\/\/[^/]+)\/star\/(albumcover|starheads)\/\d+\/(.+)$/);
    if (known) return `${known[1]}/star/${known[2]}/{size}/${known[3]}`;
    return u;
  }
  let rel = p.replace(/^\//, "");
  if (/^[a-z]/i.test(rel) && rel.indexOf("star/") !== 0) return `https://${rel}`;
  rel = rel.replace(/\d+\//, "");
  return `https://img1.kuwo.cn/star/${kind === "artist" ? "starheads" : "albumcover"}/{size}/${rel}`;
}

function artistList(name, ids) {
  const names = String(name || "")
    .split(/[&、,，/]|\s+feat\.?\s+/i)
    .map((s) => htmlDecode(s))
    .filter(Boolean);
  const idList = String(ids || "").split(/[&,]/).map((s) => s.trim());
  if (!names.length) return [{ name: t("Unknown artist") }];
  return names.map((n, i) => ({ id: idList[i] || `name:${n}`, name: n }));
}

// Spoken word sits in the same search as music; it is not a single and only
// crowds the list out. 听书 has a page of its own now, so the filter moved out
// of toTrack and into the music search only: an audiobook album has to keep
// its chapters.
const AUDIOBOOK_RE =
  /听书|有声|广播剧|评书|小说|朗读|诵读|演播|有声书|FM|节目|相声|百家讲坛|评弹|课文|背诵|睡前故事/i;

function isSpoken(...fields) {
  return AUDIOBOOK_RE.test(fields.map((f) => String(f || "")).join(" "));
}

// The raw search item, before it is a track: the filter has to see the names
// the site sent, not the ones we shaped.
const spokenItem = (x) =>
  isSpoken(x.name || x.SONGNAME || x.songname, x.artist || x.ARTIST, x.album || x.ALBUM || x.falbum);

// Search answers slowly under load; the same ask twice is cheaper than an
// empty result.
const searchJSON = (url) => once(() => getJSON(url), 3);

// ---------------------------------------------------------------- shapes

// wapi items and old r.s items share most names but not all: musicrid vs
// MUSICRID, name vs SONGNAME, pic vs web_albumpic_short.
function toTrack(x) {
  const rid = String(x.musicrid || x.MUSICRID || x.rid || x.id || "").replace(/^MUSIC_/, "");
  if (!rid) return null;
  const name = htmlDecode(x.name || x.SONGNAME || x.songname || x.NAME || "");
  const artist = x.artist || x.ARTIST || "";
  const albumName = htmlDecode(x.album || x.ALBUM || x.falbum || x.FALBUM || "");
  if (!name) return null;
  const albumId = String(x.albumid || x.ALBUMID || x.albumId || "");
  const track = {
    id: rid,
    name,
    artists: artistList(artist, x.artistid || x.ARTISTID),
    duration: ms(x.duration || x.DURATION),
    unavailable: String(x.online || x.ONLINE || "1") === "0",
  };
  if (albumId && albumId !== "0") {
    track.album = {
      id: albumId,
      name: albumName,
      imageUrl: image(x.pic || x.pic120 || x.web_albumpic_short || x.albumpic, "album"),
    };
  }
  return track;
}

function toAlbum(x) {
  const id = String(x.albumid || x.id || "");
  if (!id || id === "0") return null;
  return {
    id,
    name: htmlDecode(x.name || x.album || x.title || ""),
    imageUrl: image(x.pic || x.img || x.hts_img || x.artistpic, "album"),
    artists: artistList(x.artist, x.artistid),
    released: String(x.releaseDate || x.pub || "").slice(0, 10),
    saved: savedAlbumsNow().some((a) => a.id === id),
  };
}

function toArtist(x) {
  const id = String(x.id || x.ARTISTID || x.artistid || "");
  if (!id || id === "0") return null;
  return {
    id,
    name: htmlDecode(x.name || x.ARTIST || x.artist || ""),
    imageUrl: image(x.pic || x.PICPATH, "artist"),
    following: followingNow().includes(id),
  };
}

function toPlaylist(x) {
  const id = String(x.playlistid || x.id || x.DC_TARGETID || "");
  if (!id) return null;
  return {
    id,
    name: htmlDecode(x.name || x.title || ""),
    imageUrl: image(x.pic || x.img || x.hts_pic, "album"),
    description: htmlDecode(x.info || x.intro || ""),
    owner: htmlDecode(x.nickname || x.userName || ""),
    trackCount: Number(x.songnum || x.total || 0),
    saved: savedPlaylistsNow().some((p) => p.id === id),
  };
}

// ---------------------------------------------------------------- search

async function findTracks(query, offset) {
  const page = Math.floor(Number(offset || 0) / PAGE);
  const d = await searchJSON(
    `${MSEARCH}?vipver=1&client=kt&ft=music&cluster=0&strategy=2012&encoding=utf8&rformat=json&mobi=1&issubtitle=1&show_copyright_off=1&pn=${page}&rn=${PAGE}&all=${encodeURIComponent(query)}`
  );
  const items = (d.abslist || []).filter((x) => !spokenItem(x)).map(toTrack).filter(Boolean);
  return { items, total: Number(d.TOTAL || items.length) };
}

// 听书那一页用的搜索：同一份结果，只留有声的那一半。
async function findSpokenTracks(query, offset) {
  const page = Math.floor(Number(offset || 0) / PAGE);
  const d = await searchJSON(
    `${MSEARCH}?vipver=1&client=kt&ft=music&cluster=0&strategy=2012&encoding=utf8&rformat=json&mobi=1&issubtitle=1&show_copyright_off=1&pn=${page}&rn=${PAGE}&all=${encodeURIComponent(query)}`
  );
  const items = (d.abslist || []).filter((x) => spokenItem(x)).map(toTrack).filter(Boolean);
  return { items, total: Number(d.TOTAL || items.length) };
}

// 一本听书就是一张专辑：章节是它的 tracks。书单按词搜出来就是书，不再
// 二次筛：单田芳的书名多半不带「评书」两个字，筛一遍反而全没了。
async function findBookAlbums(query, offset) {
  return findAlbums(query, offset);
}

async function findAlbums(query, offset) {
  const page = Math.floor(Number(offset || 0) / PAGE);
  const d = await searchJSON(
    `${MSEARCH}?vipver=1&client=kt&ft=album&cluster=0&strategy=2012&encoding=utf8&rformat=json&mobi=1&issubtitle=1&show_copyright_off=1&pn=${page}&rn=${PAGE}&all=${encodeURIComponent(query)}`
  );
  const items = (d.albumlist || d.abslist || []).map(toAlbum).filter(Boolean);
  return { items, total: Number(d.total || d.TOTAL || items.length) };
}

async function findArtists(query, offset) {
  const page = Math.floor(Number(offset || 0) / PAGE);
  const d = await searchJSON(
    `${MSEARCH}?vipver=1&client=kt&ft=artist&cluster=0&strategy=2012&encoding=utf8&rformat=json&mobi=1&issubtitle=1&show_copyright_off=1&pn=${page}&rn=${PAGE}&all=${encodeURIComponent(query)}`
  );
  const items = (d.abslist || []).map(toArtist).filter(Boolean);
  return { items, total: Number(d.TOTAL || items.length) };
}

// Playlists are not on the www search; the old r.s still answers them.
async function findPlaylists(query, offset) {
  const page = Math.floor(Number(offset || 0) / PAGE);
  const d = await once(() =>
    getJSON(
      `${OLDSEARCH}?all=${encodeURIComponent(query)}&ft=playlist&itemset=web_2013&client=kt&pn=${page}&rn=${PAGE}&rformat=json&encoding=utf8&mobi=1`
    )
  );
  const items = (d.abslist || []).map(toPlaylist).filter(Boolean);
  return { items, total: Number(d.TOTAL || d.HIT || items.length) };
}

export async function search({ query, kind, offset = 0 }) {
  const q = String(query || "").trim();
  if (!q) return { [kind]: [], more: false };
  const page = Math.floor(Number(offset || 0) / PAGE);
  if (kind === "albums") {
    const r = await findAlbums(q, offset);
    return { albums: r.items, more: r.total > page * PAGE + r.items.length };
  }
  if (kind === "artists") {
    const r = await findArtists(q, offset);
    return { artists: r.items, more: r.total > page * PAGE + r.items.length };
  }
  if (kind === "playlists") {
    const r = await findPlaylists(q, offset);
    return { playlists: r.items, more: r.total > page * PAGE + r.items.length };
  }
  if (kind === "tracks") {
    let r = await findTracks(q, offset);
    // 搜「童林传」这类书时音乐那边一首不剩，就拿听书的回目顶上。
    if (!r.items.length && !page) {
      const spoken = await findSpokenTracks(q, offset).catch(() => ({ items: [] }));
      if (spoken.items.length) r = spoken;
    }
    remember(r.items);
    return { tracks: r.items, more: r.total > page * PAGE + r.items.length };
  }
  return { [kind]: [], more: false };
}

export async function suggest({ query }) {
  const q = String(query || "").trim();
  if (!q) return [];
  try {
    const words = await hotWords(20);
    return words.filter((w) => w.toLowerCase().includes(q.toLowerCase())).slice(0, 10);
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------- charts

// The charts the web app lists, ids as its rank page carries them.
const CHARTS = [
  { id: "16", name: "热歌榜" },
  { id: "93", name: "飙升榜" },
  { id: "17", name: "新歌榜" },
  { id: "26", name: "经典怀旧榜" },
  { id: "18", name: "华语榜" },
  { id: "104", name: "华语新歌榜" },
  { id: "278", name: "古风音乐榜" },
  { id: "284", name: "热评榜" },
  { id: "242", name: "电音榜" },
  { id: "187", name: "流行趋势榜" },
  { id: "329", name: "说唱榜" },
  { id: "182", name: "粤语榜" },
  { id: "22", name: "欧美榜" },
  { id: "184", name: "韩语榜" },
  { id: "183", name: "日语榜" },
  { id: "64", name: "影视金曲榜" },
  { id: "145", name: "会员畅听榜" },
];

const chartName = (id) => (CHARTS.find((c) => c.id === String(id)) || {}).name || "";

async function chartPage(id, pn, rn) {
  // The chart endpoint stops answering above 30 per page.
  const d = await wapi("bang/bang/musicList", { bangId: id, pn: pn || 1, rn: Math.min(Number(rn) || PAGE, PAGE) });
  const data = d.data || {};
  const tracks = (data.musicList || []).map(toTrack).filter(Boolean);
  return { tracks, total: Number(data.num || tracks.length), imageUrl: image(data.img, "album"), pub: data.pub };
}

// 榜单封面只有榜单自己的 musicList 给（data.img），列表接口没有。
// 一次拿一条、存七天：排行榜页要十七张，图又基本不动。
const COVER_TTL = 7 * 24 * 60 * 60 * 1000;

async function chartPosters() {
  const cache = load("chartCovers", {});
  const now = Date.now();
  const stale = CHARTS.filter((c) => {
    const held = cache[c.id];
    return !held || !held.img || now - Number(held.at || 0) > COVER_TTL;
  });
  // 17 个请求一起打出去会被站点掐掉一两个，分 4 个一批，每批之间让一步。
  let done = [];
  for (let i = 0; i < stale.length; i += 4) {
    const batch = stale.slice(i, i + 4);
    done = done.concat(
      await Promise.all(
        batch.map(async (c) => {
          try {
            const d = await once(() => wapi("bang/bang/musicList", { bangId: c.id, pn: 1, rn: 1 }), 2);
            const data = (d || {}).data || {};
            // 有的榜（华语榜）干脆不给 img，就拿它第一首的专辑封面顶上。
            const first = (data.musicList || [])[0] || {};
            const img = image(data.img, "album") || image(first.pic || first.albumpic, "album");
            if (!img) return false;
            cache[c.id] = { img, at: now };
            return true;
          } catch {
            return false;
          }
        })
      )
    );
  }
  if (done.some(Boolean)) save("chartCovers", cache);
  const out = {};
  for (const c of CHARTS) {
    const held = cache[c.id];
    if (held && held.img) out[c.id] = held.img;
  }
  return out;
}

// 站点的榜单在应用里是一张带封面的卡片。
function chartLink(c, posters) {
  const link = { title: c.name, page: `bang:${c.id}`, subtitle: t("Updated daily") };
  if (posters && posters[c.id]) link.imageUrl = posters[c.id];
  return link;
}

// ---------------------------------------------------------------- audiobooks

// 酷我没有给网页开听书频道，但听书的内容就在同一个曲库里：一本书是一张
// 专辑，回目是它的 tracks，取流也走同一个 playUrl。所以这一页的书单靠
// 搜索拼出来，进书以后章节照常播。
const BOOK_GENRES = [
  { title: "Storytelling", query: "评书" },
  { title: "Xiangsheng", query: "相声" },
  { title: "Audiobook novels", query: "有声小说" },
  { title: "Bedtime stories", query: "睡前故事" },
  { title: "Kids' stories", query: "儿童故事" },
  { title: "History", query: "历史 有声" },
  { title: "Mystery", query: "悬疑 有声小说" },
  { title: "Fantasy", query: "玄幻 有声小说" },
  { title: "Urban", query: "都市 有声小说" },
  { title: "Talks & lectures", query: "百家讲坛" },
];

// 说书先生的书架：一个名字搜下去，出来的多是他的整本书。
const STORYTELLERS = ["单田芳", "郭德纲", "刘兰芳", "袁阔成"];

const SHELF_TTL = 6 * 60 * 60 * 1000;

// 搜人名的结果里混着给这人写的歌、原声带和伴奏；书单不收这些。
const MUSIC_ALBUM_RE = /歌|翻唱|伴奏|背景音乐|原声带|配乐|音乐$/i;
const keepBook = (a) => !MUSIC_ALBUM_RE.test(a.name) && !a.artists.some((x) => /producer/i.test(x.name));

// 这些搜索很贵（一次要等两三秒），书单又是几天不动的，存六个小时。
async function shelfFor(query, want) {
  const cache = load("bookShelves", {});
  const held = cache[query];
  const now = Date.now();
  if (held && held.items && held.items.length && now - Number(held.at || 0) < SHELF_TTL) {
    return held.items.filter(keepBook).slice(0, want || 12);
  }
  try {
    const r = await once(() => findBookAlbums(query, 0), 2);
    const items = r.items.slice(0, want || 12);
    if (items.length) {
      cache[query] = { items, at: now };
      save("bookShelves", cache);
      return items.filter(keepBook);
    }
  } catch {}
  return held && held.items ? held.items.slice(0, want || 12) : [];
}

// 几位先生的书轮着排，免得头一屏全是一个人。搜人名也会搜出别人的合辑，
// 所以只收书名带他名字的，或者艺人正好是他。
async function storytellerShelf(want) {
  const lists = await Promise.all(
    STORYTELLERS.map(async (who) => {
      const list = await shelfFor(who, 8).catch(() => []);
      // 书名带他名字还不够，署名得是他本人（或者站点认不出的佚名）——
      // 「郭德纲」这首歌就是别人写的。
      const named = list.filter(
        (a) => a.name.includes(who) && a.artists.every((x) => x.name === who || /unknown/i.test(x.name))
      );
      const credited = list.filter((a) => !a.name.includes(who) && a.artists.some((x) => x.name === who));
      return named.concat(credited).slice(0, 4);
    })
  );
  const seen = new Set();
  const out = [];
  for (let i = 0; i < 4 && out.length < (want || 12); i++) {
    for (const list of lists) {
      const book = list[i];
      if (!book || seen.has(book.id)) continue;
      seen.add(book.id);
      out.push(book);
      if (out.length >= (want || 12)) break;
    }
  }
  return out;
}

async function booksPage() {
  const [story, novels, kids] = await Promise.all([
    storytellerShelf(12).catch(() => []),
    shelfFor("有声小说", 12).catch(() => []),
    shelfFor("睡前故事", 8).catch(() => []),
  ]);
  return {
    title: t("Audiobooks"),
    subtitle: t("Books Kuwo keeps in its music library: pick a book, then a chapter"),
    sections: [
      {
        title: t("Genres"),
        links: BOOK_GENRES.map((g) => ({ title: t(g.title), page: `books:${encodeURIComponent(g.query)}` })),
      },
      { title: t("Storytellers"), albums: story, empty: t("Kuwo did not answer") },
      { title: t("Audiobook novels"), albums: novels, empty: t("Kuwo did not answer") },
      { title: t("Bedtime stories"), albums: kids },
    ],
  };
}

// 一个题材下的书：一页三十本，多的翻页。同一页再给一批单集——酷我的
// 书页常常只挂一两回，真正的回目散在单曲里。
async function bookGenrePage(query, pn) {
  const r = await findBookAlbums(query, (pn - 1) * PAGE);
  const sections = [{ albums: r.items, empty: t("Nothing found") }];
  if (pn === 1) {
    const episodes = await findSpokenTracks(query, 0).catch(() => ({ items: [] }));
    if (episodes.items.length) {
      remember(episodes.items);
      sections.push({ title: t("Audiobook episodes"), tracks: episodes.items });
    }
  }
  if (r.total > pn * PAGE) {
    sections.push({
      links: [{ title: t("Next page"), page: `books:${encodeURIComponent(query)}:${pn + 1}` }],
    });
  }
  return {
    title: query,
    subtitle: t("Audiobooks"),
    sections,
  };
}

// 一本书：名字、封面、简介，回目一页一百回。
const BOOK_RN = 100;

async function bookPage(id, pn) {
  const d = await once(() => wapi("album/albumInfo", { albumId: id, pn, rn: BOOK_RN }), 2);
  const data = d.data || {};
  const tracks = (data.musicList || []).map(toTrack).filter(Boolean);
  if (!data.album && !tracks.length) throw fail("unavailable", t("No such album"));
  remember(tracks);
  const total = Number(data.total || tracks.length);
  const sections = [{ tracks, empty: t("Kuwo did not answer") }];
  // 有的书在专辑页只挂一两回（整本压成一条长音频，或者干脆没录全），
  // 这时按书名再搜一遍单曲，把散着的回目接在后面。
  if (pn === 1 && tracks.length <= 2) {
    const plain = htmlDecode(data.album || "").replace(/[（(][^）)]*[）)]/g, "").trim();
    const episodes = plain ? await findSpokenTracks(plain, 0).catch(() => ({ items: [] })) : { items: [] };
    const extra = episodes.items.filter((x) => !tracks.some((y) => y.id === x.id));
    if (extra.length) {
      remember(extra);
      sections.push({ title: t("Audiobook episodes"), subtitle: plain, tracks: extra });
    }
  }
  if (total > pn * BOOK_RN) {
    sections.push({
      links: [{ title: t("Next page"), subtitle: `${pn + 1}`, page: `book:${id}:${pn + 1}` }],
    });
  }
  return {
    title: htmlDecode(data.album || t("Audiobooks")),
    subtitle: artistList(data.artist, data.artistid).map((a) => a.name).join(" "),
    imageUrl: image(data.pic, "album"),
    description: htmlDecode(data.albuminfo || ""),
    sections,
  };
}

// ---------------------------------------------------------------- home

async function hotWords(count) {
  // The hot word service drops the odd request; ask twice, then fall back to
  // a few searches that always return something.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const d = await getJSON(`${HOTWORDS}?prod=web&rn=${count || 10}&encoding=utf8&rformat=json`);
      const list = (d.hotwords || []).map((w) => htmlDecode(w)).filter(Boolean);
      if (list.length) return list;
    } catch {}
  }
  return ["周杰伦", "经典老歌", "华语流行", "新歌", "粤语金曲", "古风"];
}

export async function home() {
  // 照酷我客户端的「推荐」页排：每日推荐、新歌、榜单、电台，最后是推荐歌单。
  const me = cookieMe();
  const [chart, fresh, own, posters] = await Promise.all([
    chartPage("16", 1, 20).catch(() => ({ tracks: [] })),
    chartPage("17", 1, 20).catch(() => ({ tracks: [] })),
    rcmPlaylists().catch(() => []),
    chartPosters().catch(() => ({})),
  ]);
  remember(chart.tracks.concat(fresh.tracks));

  return {
    title: t("Kuwo Music"),
    subtitle: t("Charts, search and playlists, straight from Kuwo"),
    sections: [
      {
        title: t("Daily recommendation"),
        subtitle: chartName("16"),
        tracks: chart.tracks.slice(0, 20),
        pageTitle: t("Daily recommendation"),
        morePage: "bang:16",
        empty: t("Kuwo did not answer"),
      },
      {
        title: t("New songs"),
        subtitle: t("Updated daily"),
        tracks: fresh.tracks.slice(0, 20),
        pageTitle: t("New songs"),
        morePage: "bang:17",
      },
      {
        title: t("Charts"),
        links: CHARTS.slice(0, 8).map((c) => chartLink(c, posters)),
        morePage: "ranks",
      },
      {
        title: t("Radio"),
        subtitle: t("A chart as a station: what it plays next is another page of it"),
        stations: await stations(),
      },
      {
        title: t("Recommended playlists"),
        subtitle: me ? `${t("Signed in as")} ${me.name}` : "",
        playlists: own.slice(0, 12),
        empty: t("Kuwo did not answer"),
      },
      {
        title: t("Audiobooks"),
        subtitle: t("Storytelling, novels and bedtime stories, played chapter by chapter"),
        links: BOOK_GENRES.slice(0, 6).map((g) => ({ title: t(g.title), page: `books:${encodeURIComponent(g.query)}` })),
        morePage: "books",
      },
    ],
  };
}

// 站点首页那一排「推荐歌单」；带上账号的 loginUid / loginSid 才是个人的。
async function rcmPlaylists() {
  const me = cookieMe();
  const d = await wapi("rcm/index/playlist", {
    loginUid: me ? me.id : 0,
    loginSid: me ? me.sid : "",
  });
  return (((d || {}).data || {}).list || []).map(toPlaylist).filter(Boolean);
}

export async function browse({ page }) {
  const p = String(page || "");
  if (p === "books") return booksPage();
  if (p.indexOf("books:") === 0) {
    const rest = p.slice(6).split(":");
    const query = decodeURIComponent(rest[0] || "").trim();
    if (!query) throw fail("unavailable", t("No such page"));
    return bookGenrePage(query, Math.max(1, Number(rest[1]) || 1));
  }
  if (p.indexOf("book:") === 0) {
    const rest = p.slice(5).split(":");
    if (!rest[0]) throw fail("unavailable", t("No such page"));
    return bookPage(rest[0], Math.max(1, Number(rest[1]) || 1));
  }
  if (p === "hot") {
    const words = await hotWords(24);
    return {
      title: t("Hot searches"),
      subtitle: t("What people look for on Kuwo now"),
      sections: [{ links: words.map((w) => ({ title: w, page: `search:${w}` })) }],
    };
  }
  if (p === "more") {
    const words = await hotWords(12);
    const posters = await chartPosters().catch(() => ({}));
    return {
      title: t("More"),
      sections: [
        { title: t("Hot searches"), links: words.map((w) => ({ title: w, page: `search:${w}` })) },
        { title: t("Charts"), links: CHARTS.map((c) => chartLink(c, posters)) },
      ],
    };
  }
  if (p === "lists") {
    return {
      title: t("My playlists"),
      sections: [{ title: t("My playlists"), playlists: savedPlaylistsNow(), empty: t("No playlists yet") }],
    };
  }
  if (p === "recent") {
    return {
      title: t("Recently played"),
      sections: [{ title: t("Recently played"), tracks: await recent(), empty: t("Nothing played yet") }],
    };
  }
  if (p === "ranks") {
    const posters = await chartPosters().catch(() => ({}));
    return {
      title: t("Charts"),
      sections: [
        { links: CHARTS.map((c) => chartLink(c, posters)) },
      ],
    };
  }
  if (p.indexOf("bang:") === 0) {
    const id = p.slice(5);
    const chart = await chartPage(id, 1, 60);
    remember(chart.tracks);
    return {
      title: chartName(id) || t("Charts"),
      subtitle: chart.pub ? `${t("Updated")} ${chart.pub}` : "",
      sections: [{ tracks: chart.tracks, empty: t("Kuwo did not answer") }],
    };
  }
  if (p.indexOf("search:") === 0) {
    const q = p.slice(7).trim();
    if (!q) throw fail("unavailable", t("No such page"));
    const [tracks, albums, artists, playlists] = await Promise.all([
      findTracks(q, 0).catch(() => ({ items: [] })),
      findAlbums(q, 0).catch(() => ({ items: [] })),
      findArtists(q, 0).catch(() => ({ items: [] })),
      findPlaylists(q, 0).catch(() => ({ items: [] })),
    ]);
    remember(tracks.items);
    const sections = [
      { title: t("Songs"), tracks: tracks.items, empty: t("Nothing found") },
      { title: t("Albums"), albums: albums.items },
      { title: t("Artists"), artists: artists.items },
      { title: t("Playlists"), playlists: playlists.items },
    ];
    // 搜的是书（或者音乐这边一首没找到）时，把听书那半边也摆出来：
    // 书归书，回目归回目，别跟歌混在一列里。
    if (isSpoken(q) || !tracks.items.length) {
      const [books, chapters] = await Promise.all([
        findBookAlbums(q, 0).catch(() => ({ items: [] })),
        findSpokenTracks(q, 0).catch(() => ({ items: [] })),
      ]);
      if (chapters.items.length) remember(chapters.items);
      if (books.items.length) {
        sections.push({ title: t("Audiobooks"), albums: books.items });
      }
      if (chapters.items.length) {
        sections.push({ title: t("Audiobook episodes"), tracks: chapters.items });
      }
    }
    return { title: q, sections };
  }
  throw fail("unavailable", t("No such page"));
}

// ---------------------------------------------------------------- albums & artists

export async function album({ id }) {
  if (!id || String(id) === "0") throw fail("unavailable", t("No such album"));
  // 一张听书专辑能有两三百回，一页三十回翻不过来，一次要一百回，最多要三页。
  const d = await wapi("album/albumInfo", { albumId: id, pn: 1, rn: BOOK_RN });
  const data = d.data || {};
  let tracks = (data.musicList || []).map(toTrack).filter(Boolean);
  const total = Number(data.total || tracks.length);
  for (let pn = 2; pn <= 3 && tracks.length && tracks.length < total; pn++) {
    const more = await wapi("album/albumInfo", { albumId: id, pn, rn: BOOK_RN }).catch(() => null);
    const list = ((more || {}).data || {}).musicList || [];
    if (!list.length) break;
    tracks = tracks.concat(list.map(toTrack).filter(Boolean));
  }
  if (!data.album && !tracks.length) throw fail("unavailable", t("No such album"));
  remember(tracks);
  const albumId = String(id);
  return {
    album: {
      id: albumId,
      name: htmlDecode(data.album || ""),
      imageUrl: image(data.pic, "album"),
      artists: artistList(data.artist, data.artistid),
      released: String(data.releaseDate || "").slice(0, 10),
      description: htmlDecode(data.albuminfo || ""),
      saved: savedAlbumsNow().some((a) => a.id === albumId),
    },
    tracks,
  };
}

export async function artist({ id }) {
  // A song credited to an artist Kuwo gave no id for carries "name:<artist>";
  // look that artist up by name first.
  if (String(id || "").indexOf("name:") === 0) {
    const wanted = String(id).slice(5);
    const found = await findArtists(wanted, 0).catch(() => ({ items: [] }));
    const hit = found.items.find((a) => a.name.toLowerCase() === wanted.toLowerCase()) || found.items[0];
    if (!hit) throw fail("unavailable", t("No such artist"));
    return artist({ id: hit.id });
  }
  if (!id || String(id) === "0") throw fail("unavailable", t("No such artist"));

  const info = await wapi("artist/artistInfo", { artistId: id }).catch(() => ({}));
  const one = ((info.data || {}).artistList || [])[0] || {};
  const name = htmlDecode(one.name || "");
  // An unknown id comes back as some other artist, so the id has to match.
  if (!name || String(one.id || "") !== String(id)) throw fail("unavailable", t("No such artist"));

  const [songs, albums, bio] = await Promise.all([
    wapi("artist/artistMusic", { artistid: id, pn: 1, rn: PAGE }).catch(() => ({ data: {} })),
    findAlbums(name, 0).catch(() => ({ items: [] })),
    getJSON(`${OLDSEARCH}?stype=artistinfo&artistid=${encodeURIComponent(id)}&encoding=utf8&rformat=json&mobi=1`).catch(
      () => ({})
    ),
  ]);
  const tracks = (((songs.data || {}).list) || []).map(toTrack).filter(Boolean);
  remember(tracks);

  return {
    artist: {
      id: String(id),
      name,
      imageUrl: image(one.pic, "artist"),
      description: htmlDecode(bio.desc || ""),
      following: followingNow().includes(String(id)),
    },
    tracks,
    albums: albums.items.filter((a) =>
      a.artists.some((x) => x.id === String(id) || x.name.toLowerCase() === name.toLowerCase())
    ),
  };
}

// ---------------------------------------------------------------- playlists

export async function playlist({ id }) {
  if (!id) throw fail("unavailable", t("No such playlist"));
  const d = await wapi("playlist/playListInfo", { pid: id, pn: 1, rn: 100 });
  const data = d.data || {};
  const tracks = (data.musicList || []).map(toTrack).filter(Boolean);
  if (!data.total && !tracks.length) throw fail("unavailable", t("No such playlist"));
  remember(tracks);
  const playlistId = String(id);
  return {
    id: playlistId,
    name: htmlDecode(data.name || ""),
    imageUrl: image(data.img, "album"),
    description: htmlDecode(data.info || ""),
    owner: htmlDecode(data.userName || ""),
    trackCount: Number(data.total || tracks.length),
    saved: savedPlaylistsNow().some((p) => p.id === playlistId),
    tracks,
  };
}

export async function playlists() {
  return savedPlaylistsNow();
}

export async function savePlaylist({ id, on }) {
  if (!id) return;
  const all = savedPlaylistsNow().filter((p) => p.id !== String(id));
  if (on) {
    const first = await playlist({ id }).catch(() => null);
    if (first) all.unshift({
      id: first.id,
      name: first.name,
      imageUrl: first.imageUrl,
      owner: first.owner,
      trackCount: first.trackCount,
    });
  }
  save("playlists", all);
}

// ---------------------------------------------------------------- lyrics

export async function lyrics({ id }) {
  const rid = String(id).replace(/^MUSIC_/, "");
  // The lyric endpoint answers {"data":null,"msg":"音乐查询失败"} every few
  // calls for songs it does have; a second ask usually gets the words.
  let list = [];
  for (let attempt = 0; attempt < 2 && !list.length; attempt++) {
    const d = await getJSON(`${LYRICS}?musicId=${encodeURIComponent(rid)}`).catch(() => null);
    list = (d && d.data && d.data.lrclist) || [];
  }
  if (!list.length) return {};
  const lines = list
    .map((l) => {
      const at = Number(l.time);
      const text = htmlDecode(l.lineLyric);
      if (!isFinite(at) || !text) return null;
      const m = Math.floor(at / 60);
      const s = (at - m * 60).toFixed(2);
      const mm = m < 10 ? `0${m}` : String(m);
      const ss = s.length < 5 ? `0${s}` : s;
      return `[${mm}:${ss}]${text}`;
    })
    .filter(Boolean);
  if (!lines.length) return {};
  return { lrc: lines.join("\n") };
}

// ---------------------------------------------------------------- audio

// Kuwo hands back whatever it has, which is not always what was asked for.
const kindOf = (url) => (/\/(aac|m4a)\.|\.(aac|m4a)(\?|$)/i.test(url) ? "aac" : "mp3");

export async function stream({ id }) {
  const rid = String(id).replace(/^MUSIC_/, "");

  // The web player's own route: a JSON answer with the file's url.
  try {
    const d = await getJSON(
      `${WPLAY}/music/playUrl?mid=${encodeURIComponent(rid)}&type=music&httpsStatus=1&reqId=${uuid()}&plat=web_www&from=`
    );
    const url = String(((d.data || {}).url) || "").trim();
    if (/^https?:\/\//.test(url)) return { url, type: kindOf(url) };
  } catch {}

  // Fallback to the anti server, which serves mp3 and aac.
  const want = host.setting("format") === "aac" ? ["aac", "mp3"] : ["mp3", "aac"];
  for (const fmt of want) {
    let text = "";
    try {
      text = String(
        await request(`${ANTI}?type=convert_url&format=${fmt}&response=url&rid=MUSIC_${encodeURIComponent(rid)}`)
      ).trim();
    } catch {}
    if (/^https?:\/\//.test(text)) return { url: text, type: kindOf(text) || fmt };
  }
  throw fail("unavailable", t("This song can't be played on Kuwo"));
}

// ---------------------------------------------------------------- library

const load = (k, v) => {
  try {
    const got = host.storage.get(k);
    return got == null ? v : got;
  } catch {
    return v;
  }
};
const save = (k, v) => {
  try {
    host.storage.set(k, v);
  } catch {}
};

const cached = () => load("tracks", {});
const remember = (tracks) => {
  if (!tracks || !tracks.length) return;
  const all = cached();
  for (const tr of tracks) if (tr && tr.id) all[tr.id] = tr;
  const keys = Object.keys(all);
  if (keys.length > 300) for (const k of keys.slice(0, keys.length - 300)) delete all[k];
  save("tracks", all);
};
const trackById = (id) => cached()[String(id)] || null;

const likedNow = () => load("liked", []);
const savedAlbumsNow = () => load("albums", []);
const savedPlaylistsNow = () => load("playlists", []);
const followingNow = () => load("following", []);

export async function recent() {
  return load("recent", []);
}

export async function played({ id }) {
  const tr = trackById(id);
  if (!tr) return;
  const list = load("recent", []).filter((x) => x.id !== tr.id);
  list.unshift(tr);
  save("recent", list.slice(0, 50));
}

export async function liked({ offset = 0 } = {}) {
  return { tracks: load("liked", []), more: false };
}

export async function isLiked({ ids }) {
  const set = new Set(load("liked", []).map((x) => x.id));
  const out = {};
  for (const id of ids || []) out[id] = set.has(String(id));
  return out;
}

export async function like({ id, on }) {
  const all = likedNow().filter((x) => x.id !== String(id));
  if (on) {
    const tr = trackById(id);
    if (tr) all.unshift(tr);
  }
  save("liked", all);
}

export async function savedAlbums({ offset = 0 } = {}) {
  return { albums: savedAlbumsNow(), more: false };
}

export async function saveAlbum({ id, on }) {
  if (!id || String(id) === "0") return;
  const all = savedAlbumsNow().filter((x) => x.id !== String(id));
  if (on) {
    const r = await album({ id }).catch(() => null);
    if (r) all.unshift({ ...r.album, description: undefined });
  }
  save("albums", all);
}

export async function followArtist({ id, on }) {
  if (String(id || "").indexOf("name:") === 0) return;
  const all = followingNow().filter((x) => x !== String(id));
  if (on) all.push(String(id));
  save("following", all);
}

// ---------------------------------------------------------------- stations

// A station is a chart: what it plays next is another page of that chart.
export async function stations() {
  return [
    { id: "bang:16", name: chartName("16"), description: t("Updated daily") },
    { id: "bang:93", name: chartName("93"), description: t("Updated daily") },
    { id: "bang:17", name: chartName("17"), description: t("Updated daily") },
    { id: "bang:104", name: chartName("104"), description: t("Updated daily") },
  ];
}

export async function stationNext({ id }) {
  const chart = String(id || "").replace(/^bang:/, "") || "16";
  const page = 1 + Math.floor(Math.random() * 5);
  const r = await chartPage(chart, page, PAGE).catch(() => ({ tracks: [] }));
  remember(r.tracks);
  return r.tracks;
}

/* ---------------- 账号（微信扫码登录） ---------------- */

// 酷我网页版用微信开放平台的扫码页，参数照抄站点自己的 bundle（wxLogin 函数）：
// appid=wx41c1275bb3e28427、scope=snsapi_login，回跳先落到 i.kuwo.cn 的
// WeixinCallback.jsp，它把 code 换成 res 再甩回 www.kuwo.cn/callback。
// 那个页面由站点的服务端渲染直接种下登录 Cookie（userid / sid / username / pic3 …），
// 页面里那句 window.close() 对「应用自己开的窗口」不起作用，所以窗口会一直开着，
// 等 Cookie 齐了由应用来关——这也是这里能用 webSignIn 的原因。
const SIGNIN_CALLBACK = "https://www.kuwo.cn/callback";
const SIGNIN_BACK = "http://i.kuwo.cn/US/platform/WeixinCallback.jsp?f=web&callbackUrl=" + encodeURIComponent(SIGNIN_CALLBACK);
const SIGNIN_PAGE =
  "https://open.weixin.qq.com/connect/qrconnect?appid=wx41c1275bb3e28427&response_type=code&scope=snsapi_login&redirect_uri=" +
  encodeURIComponent(SIGNIN_BACK);

const decode = (s) => {
  let v = String(s == null ? "" : s).trim();
  if (!v) return "";
  // 微信登录写下的 nickname 是站点老式的 %uXXXX 转义（uname3），
  // decodeURIComponent 见到 %u 会直接抛错，所以先把它换成字符。
  if (/%u[0-9a-fA-F]{4}/.test(v)) {
    v = v.replace(/%u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  }
  try {
    v = decodeURIComponent(v);
  } catch {
    // 已经是明文，原样用
  }
  // pic3 偶尔带一层引号
  return v.replace(/^["']+|["']+$/g, "").trim();
};

// 登录态全在这几条 Cookie 里：userid 是站点自己判断「登没登录」的那一条
// （bundle 里就是 coin = cookie("userid")），sid 是会话，username / pic3 是昵称和头像。
// 站点没有给网页端留一个「问我是谁」的接口，所以这里只认 Cookie 本身，
// 不再多跑一趟网络——过期与否，等下一次取数被站点拒了自然会露出来。
function cookieMe() {
  const cookie = cookieOf();
  const id = cookieValue(cookie, "userid");
  if (!id || id === "0") return null;
  // 网页版登录写 username，微信扫码只写 uname3（URL 编码的昵称）——两个都认，
  // 否则账号只能顶着「酷我账号」四个字。
  const name =
    decode(cookieValue(cookie, "username")) ||
    decode(cookieValue(cookie, "uname3")) ||
    decode(cookieValue(cookie, "nickname"));
  const pic = decode(cookieValue(cookie, "pic3")) || decode(cookieValue(cookie, "headimg"));
  // 微信登录也没给 sid，会话号在 websid 里；两处都试。
  const sid = decode(cookieValue(cookie, "sid")) || decode(cookieValue(cookie, "websid"));
  return {
    id: String(id),
    name: name || t("Kuwo account"),
    imageUrl: /^https?:\/\//i.test(pic) ? pic : undefined,
    sid,
  };
}

const meOut = (me) => (me ? { id: me.id, name: me.name, imageUrl: me.imageUrl } : null);

export async function signIn() {
  // 本机已经有一条（上次扫的，或设置里贴的）：先当它是好的，别逼用户再扫一次。
  const existing = cookieMe();
  if (existing) return meOut(existing);

  if (typeof host === "undefined" || typeof host.webSignIn !== "function") {
    throw fail("setup", t("This version of the app can't show a sign-in window. Paste the cookie into Settings."));
  }

  let cookie = "";
  try {
    const res = await host.webSignIn({
      url: SIGNIN_PAGE,
      cookiesOf: "https://www.kuwo.cn/",
      until: ["userid"],
      userAgent: UA,
    });
    cookie = String((res && res.cookie) || "").trim();
  } catch (e) {
    const detail = e && e.message ? `（${e.message}）` : "";
    throw fail(
      "setup",
      t("The sign-in window didn't finish. Try again, or paste the cookie into Settings.") + detail
    );
  }
  if (!cookie || !cookieValue(cookie, "userid")) {
    throw fail(
      "setup",
      t("The window closed before the scan was done. Open it again and scan the code with WeChat.")
    );
  }

  saveCookie(cookie);
  return meOut(cookieMe());
}

export async function account() {
  const me = cookieMe();
  if (!me) {
    // 没有 userid 的那条别再留着，免得每一页都白带一趟
    if (cookieOf()) clearCookie();
    return null;
  }
  return meOut(me);
}

export function signOut() {
  clearCookie();
  skipSetting = true;
}

