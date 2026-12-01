# 酷我音乐 · MyGo Music 插件

按 [egoist/mygo-music](https://github.com/egoist/mygo-music) 插件规范写的酷我音乐音源：
一个文件夹、一份 `plugin.json`、一个 `index.js`，无构建、跨平台。

当前版本 **1.4.1**。

## 安装

- **本地文件夹**：设置 → 插件 → `+` → 从文件夹安装，选这个目录。
- **zip**：`mygo-music-kuwo-plugin.zip` 同样从 `+` 里装。
- 手动：把整个文件夹放进应用的 `plugins` 目录（设置 → 插件 → `+` → 显示插件文件夹）。

最低应用版本 `0.1.20`（用了 `imageUrl` 的 `{size}` 占位符，让封面按 40 / 600 px 取图）。

## 能做什么

| 能力 | 数据来源 |
| --- | --- |
| 首页：热歌榜、热搜、排行榜入口、专辑 | `wapi.kuwo.cn/api/www/bang/bang/musicList?bangId=16` + 热搜词 + 专辑搜索 |
| 搜索：歌曲 / 专辑 / 歌手 / **歌单**，分页 30 条 | `www.kuwo.cn/search/searchMusicBykeyWord`（歌单走 `search.kuwo.cn/r.s?ft=playlist`） |
| 排行榜：17 个榜单，可翻页取任意一页 | `wapi.kuwo.cn/api/www/bang/bang/musicList?bangId=…` |
| 歌单页：真正的曲目列表（实测 649 首的歌单能全部取到） | `wapi.kuwo.cn/api/www/playlist/playListInfo?pid=…` |
| 专辑页：曲目、简介、发行日期、封面 | `wapi.kuwo.cn/api/www/album/albumInfo?albumId=…` |
| 歌手页：资料、简介、全部歌曲（实测 1707 首）、专辑 | `wapi.kuwo.cn/api/www/artist/artistInfo` + `artistMusic` + `r.s?stype=artistinfo` + 专辑搜索 |
| 歌词 | `m.kuwo.cn/newh5/singles/songinfoandlrc` |
| 播放 | `wapi.kuwo.cn/api/v1/www/music/playUrl?mid=…` → 真 MP3 直链，失败再退 `antiserver.kuwo.cn/anti.s` |
| 收藏 / 收藏歌单 / 关注歌手 / 最近播放 | 插件自己的 `host.storage` |
| 电台 | 榜单当“频率”，每次下一首取该榜随机一页 |
| **听书**：题材分类、名家书场、有声小说、睡前故事 | 专辑搜索（一本书一张专辑，回目是它的曲目） |
| 听书页：书的回目、封面、简介，一次一百回、可翻页 | `wapi.kuwo.cn/api/www/album/albumInfo?albumId=…` |

### 版本 1.4.1：账号名

微信扫码登录写下的 Cookie 里**没有 `username`**，昵称在 `uname3` 里、而且是站点老式的 `%uXXXX` 转义
（`decodeURIComponent` 见到 `%u` 直接抛错），所以账号一直顶着兜底的「酷我账号」四个字，问候语也成了
「下午好，酷我账号」。这一版：

- 昵称依次认 `username` → `uname3` → `nickname`，先解 `%uXXXX` 再走 `decodeURIComponent`，
  顺带剥掉 `pic3` 外层那对引号（不然头像的 `https://` 判断过不去）；
- 会话号 `sid` 缺失时用 `websid` 顶上（微信登录只写这一条）；
- 三条都补齐了测试（`tests/login.mjs` 第 7、8 组）。

### 版本 1.4.0：听书

酷我没有给网页端开听书频道（`tingshu.kuwo.cn` 只剩一个空壳 JSON，`www.kuwo.cn/tingshu` 落回普通首页，
`m.kuwo.cn/tingshu` 直接被墙），但**内容其实就在同一个曲库里**：一本书是一张专辑，回目是它的曲目，
取流也走同一个 `playUrl`。所以这一版把听书接在插件里，不再靠外站：

- 侧栏第二项 **听书**（`browse` 的 `books`），跟客户端一样排在「推荐」后面。
- 书单分四段：**题材分类**（评书 / 相声 / 有声小说 / 睡前故事 / 儿童故事 / 历史 / 悬疑 / 玄幻 / 都市 / 百家讲坛）、
  **名家书场**（单田芳、郭德纲、刘兰芳、袁阔成四位，按人搜、按人筛，去掉给这人写的歌与原声带）、
  **有声小说**、**睡前故事**。
- 一本听书：`book:<albumId>`，书名、封面、简介，回目一次一百回，超过一百回给「下一页」（最多往下翻到第三页）。
- 有的书在专辑页只挂一两回（整本压成一条长音频，或者站点没录全），这时按书名再搜一遍单曲，
  把散着的回目接在「听书单集」里——`童林传(300回版)` 就是这样补齐三十回的。
- 题材页 `books:<关键词>`：书一页三十本，另给一批这一题材的单集。
- 音乐搜索里**仍然**把有声内容滤掉（歌单要干净）；搜书时（关键词像书，或音乐那边一首没找到）
  才把「听书」和「听书单集」两段摆出来，`童林传` 这类搜索不再空手。
- 专辑页对听书友好：一页要一百回、最多连取三页（音乐专辑本来也就几十首，没影响）。

### 版本 1.3.0：按酷我客户端的版式重排

侧栏与首页都改成酷我客户端的样子，能力集合没变，只是摆法不同：

| 侧栏 | 对应 |
| --- | --- |
| 推荐 | 首页（`home`） |
| 听书 | `browse` 的 `books`（1.4.0 加） |
| 电台 | 内置 `stations`：4 个榜单当频率 |
| 排行 | `browse` 的 `ranks`，17 个榜，卡片带封面 |
| 更多 | `browse` 的 `more`：热搜词 + 全部榜单 |
| 我的喜欢 | 内置 `liked`（本地库） |
| 收藏专辑 | 内置 `savedAlbums`（本地库） |
| 自建歌单 | `browse` 的 `lists`（本地保存的歌单） |
| 最近播放 | `browse` 的 `recent`（本地记录） |

「推荐」页从上到下：**每日推荐**（热歌榜 20 首）→ **新歌速递**（新歌榜 20 首）→ **排行榜**（带封面的卡片，点「更多」进全榜）→ **电台**（4 个榜当频率）→ **推荐歌单**（`rcm/index/playlist`，登录后按账号算，未登录是通用清单）→ **听书**（六个题材入口，点「更多」进听书页，1.4.0 加）。

客户端侧栏里还有**下载管理、本地音乐、我的云盘、HiFi 发烧音乐**，这四项不进来：前三个是应用自己的功能，插件管不到；HiFi 要无损/会员直链，`playUrl` 给的仍是普通 MP3，硬做只会是个空入口。

### 版本 1.2.1

- 排行榜的每张卡片补上**封面**：榜单封面只在榜单自己的 `musicList` 里（`data.img`），
  十七个榜一次拿一条存七天；`华语榜` 这种不给 `img` 的，用它第一首歌的专辑封面顶上（实测 17/17 都有图）。
- 封面分批取（4 个一批、每个重试一次），免得 17 个请求一起打出去被站点掐掉一两个。

### 版本 1.2.0 相比 1.1.0

- 新增**微信扫码登录**（`signIn` / `account` / `signOut`）：登录窗口直接开酷我网页版用的那个
  微信开放平台扫码页，回跳到 `www.kuwo.cn/callback`，由站点的服务端渲染种下 `userid` 等 Cookie；
  Cookie 存在插件 storage 里，之后每一趟取数都带上。
- 登录后首页多一排 **为你推荐**（`rcm/index/playlist` 带 `loginUid` / `loginSid`，没登录时站点给的是通用清单）。
- 设置里多一项 **Cookie**，扫码窗口开不出来或反复失败时，可以把浏览器里 www.kuwo.cn 的 Cookie 粘进去（要含 `userid`）。
- 收藏 / 收藏歌单 / 关注歌手 / 最近播放**仍然在本地**：酷我网页端没有对外的「我的收藏」接口，这一段没变。

### 版本 1.1.0 相比 1.0.0

1.0.0 只能做“搜索 + 专辑 + 歌手 + 单曲播放”，歌单曲目、排行榜、歌手全量歌曲都拿不到。
这次找到了真正的原因（下面第二条坑），于是：

- 歌单曲目、专辑曲目、17 个排行榜、歌手全量歌曲全部接上；
- 播放改走网页播放器自己的 `playUrl` 接口，拿到的是与浏览器里一致的 MP3 直链，反盗链接口只作兜底；
- 导航新增 **Charts** 页，首页第一屏换成热歌榜（更实在），热搜词退为第二个入口；
- 设置项从“播放格式”改为 **备用格式**：首选流已固定为网页播放器的 MP3，只有兜底时才按这里选 MP3 / AAC。

## 账号（微信扫码登录）

酷我网页版的登录按钮开的是 `open.weixin.qq.com/connect/qrconnect?appid=wx41c1275bb3e28427&scope=snsapi_login`，
回跳参数照抄站点自己的 bundle（`wxLogin`）：微信 → `i.kuwo.cn/US/platform/WeixinCallback.jsp?f=web&callbackUrl=<www.kuwo.cn/callback>`，
酷我把 code 换成 `res` 再甩回 `www.kuwo.cn/callback`。**这个页面由服务端渲染直接种 Cookie**，不靠 JS，
页面里那句 `window.close()` 对应用自己开的窗口无效，所以窗口会一直开着，等 `userid` 到了由应用关掉。

| 项 | 值 |
| --- | --- |
| 窗口地址 | `https://open.weixin.qq.com/connect/qrconnect?appid=wx41c1275bb3e28427&response_type=code&scope=snsapi_login&redirect_uri=<i.kuwo.cn 回跳>` |
| Cookie 取自 | `https://www.kuwo.cn/` |
| 等到齐的 Cookie | `userid`（站点自己的 bundle 就是拿这条判断登没登录） |
| 登录后 Cookie 里实际有 | 微信扫码只写 `userid`、`t3`、`t3kwid`、`uname3`、`pic3`、`websid`（网页版登录才有 `username` / `sid`） |
| `account()` 从哪来 | 只解析 Cookie 本身：`userid` 认登录，昵称取 `username` → `uname3` → `nickname`，头像取 `pic3`，会话号 `sid` → `websid`；不再多跑网络 |

`uname3` 是 URL 编码的中文昵称，且可能是 `%uXXXX` 这种老式转义（`decodeURIComponent` 见到 `%u` 会抛错），
插件先换字符再解码；`pic3` 外层常有引号，一并剥掉。

三层失败文案分得开：

1. **窗口没走完 / 关太早**：`登录窗口没走完，可以重试一次，或把浏览器里的 Cookie 粘到设置里`，后面附原始原因；
2. **窗口关了但没拿到 `userid`**：`窗口关得太早，还没等到扫码完成：请重新打开登录窗口，用微信扫码`；
3. 应用版本没有 `webSignIn`（低于 0.1.4）：提示去设置里粘 Cookie。

`account()` 发现 Cookie 里没有 `userid` 就当没登录，并当场清掉；`signOut()` 清 storage，
并把设置里那条旧 Cookie 在本次运行里也不再捡（避免登出后又自己登回去）。

## 两个实现上的坑

1. **主机名写错就永远“非法”**。`www.kuwo.cn/api/www/*` 恒回
   `{"success":false,"message":"The request is illegal!"}`——带 UA、Referer、动态 cookie、
   把 `kw_token` 当 `csrf` 发，都一样。**同一条路径换到 `wapi.kuwo.cn/api/www/*` 立刻 200**，
   而且只要一个前端自己生成的 uuid 当 `reqId`，外加
   `httpsStatus=1&plat=web_www&from=`，**不需要登录、不需要 csrf、不需要 cookie**。
   这也是先前误判“必须登录”的根源：浏览器里能成功，是因为它自带会话；curl 打在 `www` 上就死。
   顺带说明：**1.1.0 时扫码登录救不了这一条**——卡的是域名不是身份；1.2.0 加登录是为了账号本身（见下）。
2. **`mobi=1` 不能省**。不带它，`search.kuwo.cn/r.s` 返回单引号伪 JSON（`{'PN':'0',...}`），
   `JSON.parse` 直接失败；带上就是严格双引号 JSON。`parse()` 里仍留了一层容错转换。

另外：结果里的时长单位都是**秒**（`DURATION`、wapi 的 `duration`、专辑与榜单的 `duration`），
歌词 `time` 是秒字符串，插件统一换成毫秒；`bang` 接口每页最多 30 条，超过 30 直接不回数据。

## 接口表（2026-11-17 实测）

**可用**

| 端点 | 说明 |
| --- | --- |
| `wapi.kuwo.cn/api/www/bang/bang/musicList?bangId=16&pn=1&rn=30` | 榜单曲目，`num` 300；16/93/17/26/104/22/145 等均实测有数据；`rn>30` 不回数据 |
| `wapi.kuwo.cn/api/www/playlist/playListInfo?pid=…&pn=1&rn=100` | 歌单元信息 + `musicList` |
| `wapi.kuwo.cn/api/www/album/albumInfo?albumId=…` | 专辑 + `album/artist/releaseDate/albuminfo/musicList` |
| `wapi.kuwo.cn/api/www/artist/artistInfo?artistId=…` | `artistList[0]`：`id/name/pic/artistFans`（无简介，简介另取 r.s） |
| `wapi.kuwo.cn/api/www/artist/artistMusic?artistid=…&pn=1&rn=30` | 歌手歌曲，`total` 真实 |
| `wapi.kuwo.cn/api/www/music/musicInfo?mid=…` | 单曲元信息（未进插件，够用不到） |
| `wapi.kuwo.cn/api/v1/www/music/playUrl?mid=…&type=music` | `data.url` 真 MP3 直链 |
| `www.kuwo.cn/search/searchMusicBykeyWord?...&mobi=1` | `ft=music/album/artist`，翻页 `pn` 从 0 起 |
| `search.kuwo.cn/r.s?ft=playlist&mobi=1` | 歌单搜索（`name/playlistid/songnum/pic/intro/nickname/playcnt`） |
| `search.kuwo.cn/r.s?stype=artistinfo` | 歌手简介（`desc`），无歌曲 |
| `m.kuwo.cn/newh5/singles/songinfoandlrc` | 歌词，偶发 `{"data":null,"msg":"音乐查询失败"}`，已重试 |
| `antiserver.kuwo.cn/anti.s` | mp3 ✓、aac ✓、flac `refuse request!` |
| `hotword.kuwo.cn/hotword.s` | 热搜词，偶发 503，已重试并带静态兜底 |

**不可用（别再试）**

| 端点 | 结果 |
| --- | --- |
| `www.kuwo.cn/api/www/*`、`www.kuwo.cn/api/v1/www/*` | `The request is illegal!`（换主机才行） |
| `wapi.kuwo.cn/api/www/music/playUrl`、`.../api/www/music/lyric`、`.../api/v1/www/music/lyric` | 404 |
| `wapi.kuwo.cn/api/www/bang/bangList`、`.../bang/list`、`.../artist/album`、`.../playlist/playList` | 404 |
| `wapi.kuwo.cn/api/www/artist/artistAlbum` | 502 upstream |
| `nplserver.kuwo.cn/pl.svc` | 元信息有，`musiclist` 恒空 |
| `stype=rank/hot/hotmusic/bang/top/recommend/newmusic` | `abslist: []` |
| `stype=artist`（歌手歌曲） | 脏数据，total 在 6/187/155 间跳 |
| `format=flac|aac` 作为 playUrl 参数 | 被忽略，仍回同一 MP3 |

### 榜单 id → 名字

`data` 里没有榜单名，名字来自 `https://www.kuwo.cn/rankList` 的 NUXT 数据
（尾部实参 `f="16"` 即热歌榜 sourceid，其余以 `{sourceid:"93",…,name:"酷我飙升榜"}` 明文出现）。

内置 17 个：16 热歌榜 / 93 飙升榜 / 17 新歌榜 / 26 经典怀旧榜 / 18 华语榜 / 104 华语新歌榜 /
278 古风音乐榜 / 284 热评榜 / 242 电音榜 / 187 流行趋势榜 / 329 说唱榜 / 182 粤语榜 /
22 欧美榜 / 184 韩语榜 / 183 日语榜 / 64 影视金曲榜 / 145 会员畅听榜。

注意页面上的榜单 `id`（`489927` 之类）**不是** `bangId`，传进去只会拿到空列表。

## 已知边界

- **FLAC / VIP 曲目**：`playUrl` 给的是普通 MP3；`anti.s` 对 flac 恒 `refuse request!`。要 FLAC 得先有会员会话，插件不做。
- **云收藏、评论**：酷我网页端没有对外的「我的收藏 / 我的歌单」接口，登录也拿不到；收藏与“我喜欢”仍存在插件自己的 storage 里。登录只影响取数时带的 Cookie（账号态）与首页推荐。
- **听书**：内容来自酷我曲库里的有声专辑，站点没有单独的听书接口，所以书单是按关键词搜出来的
  （名家、题材、书名），不是一份官方的分类目录；搜「睡前故事」这类词也会捞出同名的音乐专辑。
  **音乐搜索照旧把有声内容滤掉**（`听书|有声|评书|小说|相声|…`），听书的内容只在听书页、搜书的段落
  和听书专辑页里出现。
- **歌单只取前 100 首**（`rn=100` 一次拿完，避免打开时连打多页）。

## 文件

```
mygo-music-kuwo-plugin/
├── plugin.json          # id / name / version / permissions / settings / navigation
├── index.js             # 全部导出
├── locales/
│   └── zh-CN.json       # 英文原文 → 中文
├── tests/
│   ├── harness.mjs      # 用假的 host 在 Node 里跑 index.js
│   ├── login.mjs        # 扫码登录 / Cookie / 登出
│   └── books.mjs        # 听书：书单、题材页、书页翻页、搜索兜底
└── README.md
```

## 导出

`home`、`browse`、`search`、`suggest`、`album`、`artist`、`playlist`、`playlists`、
`savePlaylist`、`lyrics`、`stream`、`recent`、`played`、`liked`、`isLiked`、`like`、
`savedAlbums`、`saveAlbum`、`followArtist`、`stations`、`stationNext`、
`signIn`、`account`、`signOut`。

`browse` 支持的 page：`hot`、`ranks`、`more`、`books`、`lists`、`recent`、`bang:<bangId>`、
`books:<关键词>[:页码]`、`book:<albumId>[:页码]`、`search:<关键词>`。

## 权限

`permissions.network` 白名单：`www.kuwo.cn`、`wapi.kuwo.cn`、`search.kuwo.cn`、
`antiserver.kuwo.cn`、`hotword.kuwo.cn`、`m.kuwo.cn`、`*.kuwo.cn`、`*.kwcdn.kuwo.cn`。
取流直链会落在 `kw-bj.kuwo.cn`、`kw-lv.kuwo.cn`、`kw-er.kuwo.cn`、`kw-cn.kuwo.cn`，由 `*.kuwo.cn` 覆盖。

## 封面

wapi 直接给完整 URL（`https://img2.kuwo.cn/star/albumcover/500/…`），插件把中间的宽度换成 `{size}`；
旧式相对路径（`300/s4s86/95/3059703046.jpg`）补主机并按 `albumcover` / `starheads` 重写。
歌单封面是 `star/userpl2015/…/<名字>_240.jpg`，宽度写在文件名里，**不能**替换目录，否则 503——原样保留。

## 自测

```js
globalThis.host = {
  t: (s) => s,
  setting: (k) => (k === "format" ? "mp3" : ""),
  storage: { get: () => null, set: () => {}, remove: () => {} },
};
const m = await import("./index.js");
console.log(await m.home());
console.log(await m.search({ query: "周杰伦", kind: "tracks", offset: 0 }));
console.log(await m.playlist({ id: "3720681210" }));
console.log(await m.browse({ page: "bang:16" }));
console.log(await m.stream({ id: "228908" }));
```

登录那段、听书那段都用假的宿主跑，不需要真的扫码或联网：

```sh
node --experimental-vm-modules tests/login.mjs
node --experimental-vm-modules tests/books.mjs
```

## 发布

仓库根放 `plugin.json`，加上 topic `mygo-music-plugin`，安装链接：

```
mygo-music://install-plugin?repo=<owner>/<repo>
```
