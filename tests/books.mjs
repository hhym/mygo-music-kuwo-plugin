// 听书那一页：书是专辑、回目是 tracks；书单靠搜索拼，缓存六个小时。
import assert from "node:assert/strict";
import { load, fixtureFetch } from "./harness.mjs";

const track = (rid, name, artist, album, albumId) => ({
  musicrid: `MUSIC_${rid}`,
  name,
  artist,
  album,
  albumid: albumId,
  duration: 1400,
});

const searchAlbums = (list, total) => JSON.stringify({ total, albumlist: list });
const searchTracks = (list, total) => JSON.stringify({ TOTAL: total, abslist: list });

const book = (id, name, artist) => ({
  albumid: id,
  name,
  artist,
  pic: `https://img4.kuwo.cn/star/albumcover/300/${id}.jpg`,
});
// 缓存里存的是已经成形的那种，不是站点原样给的。
const shaped = (id, name, artist) => ({
  id,
  name,
  artists: [{ id: `a${id}`, name: artist }],
  imageUrl: `https://img4.kuwo.cn/star/albumcover/300/${id}.jpg`,
  released: "",
  saved: false,
});

// 1. 侧栏那一页：题材、名家书场、有声小说、睡前故事各一段，书单从缓存里拿
{
  const shelves = {
    单田芳: { items: [shaped("101815", "单田芳：童林传(250回)", "单田芳")], at: Date.now() },
    郭德纲: { items: [shaped("51557013", "郭德纲单口相声全集", "郭德纲")], at: Date.now() },
    有声小说: { items: [shaped("32974415", "大宋的智慧（我影随风有声小说）", "我影随风有声小说")], at: Date.now() },
    睡前故事: { items: [shaped("57754034", "睡前故事", "小雨姐姐")], at: Date.now() },
  };
  const { api } = await load({
    storage: { bookShelves: shelves },
    fetch: fixtureFetch({}),
  });
  const page = await api.browse({ page: "books" });
  assert.equal(page.title, "听书");
  const kinds = page.sections.map((s) => (s.links ? "links" : "albums"));
  assert.equal(kinds.join(","), "links,albums,albums,albums");
  assert.equal(page.sections[0].links.length, 10);
  assert.equal(page.sections[0].links[0].page, `books:${encodeURIComponent("评书")}`);
  assert.equal(page.sections[1].title, "名家书场");
  assert.equal(page.sections[1].albums[0].id, "101815");
  assert.ok(page.sections[1].albums[0].imageUrl.includes("albumcover"));
}

// 2. 一个题材：书列表，翻页卡带下一页
{
  const pages = [];
  const fetch = async (url) => {
    pages.push(String(url));
    const pn = Number(new URL(String(url)).searchParams.get("pn"));
    const list = pn === 0 ? [book("1", "评书甲", "甲")] : [book("2", "评书乙", "乙")];
    return new Response(searchAlbums(list, 40), { status: 200 });
  };
  const { api } = await load({ fetch });
  const first = await api.browse({ page: `books:${encodeURIComponent("评书")}` });
  assert.equal(first.title, "评书");
  assert.equal(first.sections[0].albums[0].id, "1");
  assert.equal(first.sections[1].links[0].page, `books:${encodeURIComponent("评书")}:2`);
  const second = await api.browse({ page: `books:${encodeURIComponent("评书")}:2` });
  assert.equal(second.sections[0].albums[0].id, "2");
  assert.ok(!second.sections[1], "最后一页不再给下一页");
  assert.ok(pages.some((u) => u.includes("pn=1")), "第二页按 offset 折成 pn=1");
}

// 3. 一本书：回目当 tracks，超过一百回给下一页；快照进最近播放的曲库
{
  const fetched = [];
  const fetch = async (url) => {
    fetched.push(String(url));
    const u = new URL(String(url));
    const pn = Number(u.searchParams.get("pn"));
    const list =
      pn === 1
        ? [track(596762, "童林传（上）0001", "鞍山广播评书", "单田芳：童林传(250回)", "101815")]
        : [track(596792, "童林传（上）0031", "鞍山广播评书", "单田芳：童林传(250回)", "101815")];
    return new Response(
      JSON.stringify({
        code: 200,
        data: {
          album: "单田芳：童林传(250回)",
          artist: "单田芳",
          pic: "https://img4.kuwo.cn/star/albumcover/300/s3s39/12/1320999399.jpg",
          albuminfo: "传统评书。",
          total: 250,
          musicList: list,
        },
      }),
      { status: 200 }
    );
  };
  const { api, host } = await load({ fetch });
  const page = await api.browse({ page: "book:101815" });
  assert.equal(page.title, "单田芳：童林传(250回)");
  assert.equal(page.subtitle, "单田芳");
  assert.equal(page.sections[0].tracks.length, 1);
  assert.equal(page.sections[0].tracks[0].name, "童林传（上）0001");
  assert.equal(page.sections[1].links[0].page, "book:101815:2");
  assert.ok(fetched[0].includes("rn=100"), "一页要一百回");
  const next = await api.browse({ page: "book:101815:2" });
  assert.equal(next.sections[0].tracks[0].id, "596792");
  assert.equal(page.sections[0].tracks[0].album.id, "101815", "回目带着书封");
}

// 4. 音乐搜索照旧把有声的那一半滤掉
{
  const body = searchTracks(
    [
      track(1, "七里香", "周杰伦", "七里香", "10"),
      track(596762, "童林传（上）0001", "鞍山广播评书", "单田芳：童林传(250回)", "101815"),
    ],
    2
  );
  const { api } = await load({ fetch: fixtureFetch({ searchMusicBykeyWord: body }) });
  const r = await api.search({ query: "周杰伦", kind: "tracks" });
  assert.equal(r.tracks.map((x) => x.name).join("|"), "七里香");
}

// 5. 音乐那边一首不剩时，搜索拿听书回目顶上（搜「童林传」不再空手）
{
  const body = searchTracks([track(596762, "童林传（上）0001", "鞍山广播评书", "单林传", "101815")], 3600);
  const { api } = await load({ fetch: fixtureFetch({ searchMusicBykeyWord: body }) });
  const r = await api.search({ query: "童林传", kind: "tracks" });
  assert.equal(r.tracks.length, 1);
  assert.equal(r.tracks[0].name, "童林传（上）0001");
  assert.equal(r.tracks[0].album.id, "101815");
}

// 6. 搜书那一页：书单和回目分两段，不跟歌混
{
  const routes = {
    "ft=music": searchTracks([track(596762, "童林传（上）0001", "鞍山广播评书", "单田芳：童林传(250回)", "101815")], 1),
    "ft=album": searchAlbums([book("101815", "单田芳：童林传(250回)", "单田芳")], 1),
    "ft=artist": searchTracks([], 0),
    "ft=playlist": searchTracks([], 0),
  };
  const { api } = await load({ fetch: fixtureFetch(routes) });
  const page = await api.browse({ page: `search:${encodeURIComponent("童林传")}` });
  const titles = page.sections.map((s) => s.title);
  assert.ok(titles.includes("听书"));
  assert.ok(titles.includes("听书单集"));
  const books = page.sections.find((s) => s.title === "听书");
  assert.equal(books.albums[0].id, "101815");
}

// 7. 专辑页（点书封进来时走的那条）：听书专辑不再只剩三十回
{
  let calls = 0;
  const fetch = async (url) => {
    calls++;
    const pn = Number(new URL(String(url)).searchParams.get("pn"));
    const list = [track(596760 + pn, `童林传 第${pn}回`, "单田芳", "单田芳：童林传(250回)", "101815")];
    return new Response(
      JSON.stringify({
        code: 200,
        data: { album: "单田芳：童林传(250回)", artist: "单田芳", total: 250, musicList: list },
      }),
      { status: 200 }
    );
  };
  const { api } = await load({ fetch });
  const r = await api.album({ id: "101815" });
  assert.equal(r.album.name, "单田芳：童林传(250回)");
  assert.equal(r.tracks.length, 3, "一百回一页，最多三页");
  assert.equal(calls, 3);
}

console.log("books ok");
