// Loads index.js the way MyGo Music does, with a stand-in for its host global,
// so the plugin can be tried from Node (22+) against faked responses.
import { readFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { SourceTextModule, createContext } from "node:vm";

const dir = fileURLToPath(new URL("..", import.meta.url));

export async function load({ fetch: fetchImpl = fetch, settings = {}, storage = {}, webSignIn = null } = {}) {
  const locale = JSON.parse(await readFile(join(dir, "locales/zh-CN.json"), "utf8").catch(() => "{}"));
  const saved = { ...storage };
  const calls = { webSignIn: [] };
  const host = {
    platform: process.platform,
    arch: process.arch,
    dir,
    dataDir: await mkdtemp(join(tmpdir(), "kuwo-")),
    storage: {
      get: (k) => (k in saved ? saved[k] : null),
      set: (k, v) => {
        saved[k] = v;
      },
      remove: (k) => {
        delete saved[k];
      },
    },
    setting: (key) => settings[key] ?? "",
    t: (text) => locale[text] ?? text,
    language: () => "zh-CN",
    openURL: (u) => console.log("openURL", u),
    webSignIn: async (o) => {
      calls.webSignIn.push(o);
      if (!webSignIn) throw new Error("no sign-in window here");
      return webSignIn(o);
    },
  };
  const source = await readFile(join(dir, "index.js"), "utf8");
  const mod = new SourceTextModule(source, {
    identifier: "index.js",
    context: createContext({
      URL,
      URLSearchParams,
      TextEncoder,
      TextDecoder,
      Uint8Array,
      AbortController,
      fetch: fetchImpl,
      setTimeout,
      clearTimeout,
      console,
      host,
      structuredClone,
    }),
  });
  await mod.link(() => {
    throw new Error("plugins import nothing");
  });
  await mod.evaluate();
  return { api: mod.namespace, host, storage: saved, calls };
}

// A fetch that answers from a table of URL → body, refusing anything else.
export function fixtureFetch(routes) {
  return async (url) => {
    const key = Object.keys(routes).find((k) => String(url).includes(k));
    if (!key) throw new Error(`unexpected fetch: ${url}`);
    const route = routes[key];
    if (typeof route === "string") {
      return new Response(route, { status: 200, headers: { "content-type": "application/json; charset=utf-8" } });
    }
    return new Response(route.body, {
      status: route.status || 200,
      headers: { "content-type": "application/json; charset=utf-8", ...(route.headers || {}) },
    });
  };
}
