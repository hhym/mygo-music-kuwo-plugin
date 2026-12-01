// 微信扫码登录那段：登录窗口怎么开的、Cookie 落在哪、account 认成谁。
import assert from "node:assert/strict";
import { load, fixtureFetch } from "./harness.mjs";

const me = {
  userid: "1234567890",
  sid: "s1234567",
  username: encodeURIComponent("书铭"),
  pic3: encodeURIComponent("https://img1.kuwo.cn/star/starheads/500/12/34/567.jpg"),
};

const cookieOf = (obj) => Object.entries(obj).map(([k, v]) => `${k}=${v}`).join("; ");

// 1. 窗口地址：微信开放平台扫码页，回跳是酷我自己的 callback
{
  let seen = null;
  const { api, storage, calls } = await load({
    webSignIn: async (o) => {
      seen = o;
      return { cookie: cookieOf(me) };
    },
  });
  const who = await api.signIn();
  assert.equal(calls.webSignIn.length, 1);
  assert.match(seen.url, /^https:\/\/open\.weixin\.qq\.com\/connect\/qrconnect/);
  assert.match(seen.url, /appid=wx41c1275bb3e28427/);
  assert.match(seen.url, /scope=snsapi_login/);
  const back = decodeURIComponent(seen.url.split("redirect_uri=")[1]);
  assert.equal(back, "http://i.kuwo.cn/US/platform/WeixinCallback.jsp?f=web&callbackUrl=" + encodeURIComponent("https://www.kuwo.cn/callback"));
  assert.equal(seen.cookiesOf, "https://www.kuwo.cn/");
  assert.equal(Array.from(seen.until).join(","), "userid");
  assert.ok(seen.userAgent && seen.userAgent.includes("Chrome"));

  // 2. 扫码回来的是谁：昵称解码、头像留着
  assert.equal(who.id, "1234567890");
  assert.equal(who.name, "书铭");
  assert.equal(who.imageUrl, "https://img1.kuwo.cn/star/starheads/500/12/34/567.jpg");
  assert.ok(storage.cookie.includes("userid=1234567890"));
}

// 3. 重启之后：Cookie 从 storage 里捡回来，account 不用再开窗口
{
  const { api, calls } = await load({ storage: { cookie: cookieOf(me) } });
  const who = await api.account();
  assert.equal(who.name, "书铭");
  assert.equal(calls.webSignIn.length, 0);
}

// 4. 没有 userid 的 Cookie 不算登录，而且会被清掉
{
  const { api, storage } = await load({ storage: { cookie: "Hm_lvt_x=1; kw_token=abc" } });
  assert.equal(await api.account(), null);
  assert.equal(storage.cookie, undefined);
}

// 5. 登出：storage 清空，设置里那条也不再捡
{
  const { api, storage } = await load({
    settings: { cookie: cookieOf(me) },
    webSignIn: async () => ({ cookie: cookieOf(me) }),
  });
  assert.equal((await api.account()).name, "书铭");
  api.signOut();
  assert.equal(storage.cookie, undefined);
  assert.equal(await api.account(), null);
}

// 6. 登录之后每一趟取数都带 Cookie
{
  const sent = [];
  const cookie = cookieOf(me);
  const { api } = await load({
    storage: { cookie },
    fetch: (url, init) => {
      sent.push({ url: String(url), cookie: (init && init.headers && init.headers.Cookie) || "" });
      return Promise.resolve(new Response('{"code":200,"data":{"list":[]}}', { status: 200 }));
    },
  });
  await api.home();
  assert.ok(sent.length > 0);
  for (const r of sent) assert.equal(r.cookie, cookie);
}

// 7. 没登录时不带 Cookie，首页也没有「为你推荐」
{
  const sent = [];
  const { api } = await load({
    fetch: (url, init) => {
      sent.push((init && init.headers && init.headers.Cookie) || "");
      return Promise.resolve(new Response('{"code":200,"data":{"list":[]}}', { status: 200 }));
    },
  });
  await api.home();
  assert.ok(sent.length > 0);
  for (const c of sent) assert.equal(c, "");
}

// 6b. 登录之后首页多出「为你推荐」，并且推荐歌单带着账号参数
{
  const asked = [];
  const { api } = await load({
    storage: { cookie: cookieOf(me) },
    fetch: (url) => {
      asked.push(String(url));
      return Promise.resolve(new Response('{"code":200,"data":{"list":[]}}', { status: 200 }));
    },
  });
  await api.home();
  const rcm = asked.find((u) => u.includes("rcm/index/playlist"));
  assert.ok(rcm, "问过推荐歌单");
  assert.match(rcm, /loginUid=1234567890/);
  assert.match(rcm, /loginSid=s1234567/);
}

// 8. 窗口关太早：给出「重扫一次」的话，而不是把空 Cookie 存下来
{
  const { api, storage } = await load({ webSignIn: async () => ({ cookie: "kw_token=abc" }) });
  await assert.rejects(() => api.signIn(), (e) => e.code === "setup" && /扫码/.test(e.message));
  assert.equal(storage.cookie, undefined);
}

console.log("login ok");

// 7. 微信扫码写下的 Cookie 只有 uname3（%uXXXX 转义）和 websid，没有 username / sid：
//    账号名要从 uname3 认出来，头像那层引号也要剥掉。
{
  const wechat = [
    "pic3=%22https%3A%2F%2Fimg1.kuwo.cn%2Fstar%2Fstarheads%2F500%2F12.jpg%22",
    "t3=weixin",
    "t3kwid=53354152",
    "uname3=%u8D5E%u6210",
    "userid=53354152",
    "websid=20650292802",
  ].join("; ");
  const { api } = await load({ storage: { cookie: wechat } });
  const who = await api.account();
  assert.equal(who.id, "53354152");
  assert.equal(who.name, "赞成");
  assert.equal(who.imageUrl, "https://img1.kuwo.cn/star/starheads/500/12.jpg");
}

// 8. 昵称是 %uXXXX 与普通百分号编码混着写的，也能解
{
  const { api } = await load({
    storage: { cookie: "userid=1; uname3=%u8D5E%E8%BF%99%E4%B8%AA" },
  });
  const who = await api.account();
  assert.equal(who.name, "赞这个");
}
