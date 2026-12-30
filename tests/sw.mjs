// 서비스 워커 저장분(캐시) 시험: 같은 주소(musicalpe.github.io)를 쓰는 다른 앱의 저장분은 건드리지 않고,
// 이 앱의 예전 저장분만 지우는지 — 실제 웹 주소(localhost)로 띄워서 확인
import fs from "fs";
import http from "http";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const sw = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
const PREFIX = (sw.match(/const CACHE\s*=\s*"([\w-]+-)v/) || [])[1];
const CUR = (sw.match(/const CACHE\s*=\s*"([^"]+)"/) || [])[1];
const problems = [], check = (ok, msg) => { if (!ok) problems.push(msg); };
const types = {".html":"text/html", ".js":"text/javascript", ".json":"application/json", ".webmanifest":"application/manifest+json", ".png":"image/png", ".svg":"image/svg+xml", ".css":"text/css", ".txt":"text/plain; charset=utf-8"};
const srv = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split("?")[0]); if (p.endsWith("/")) p += "index.html";
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()){ res.writeHead(404); res.end(); return; }
  res.writeHead(200, {"content-type": types[path.extname(f)] || "application/octet-stream"}); fs.createReadStream(f).pipe(res);
});
await new Promise(r => srv.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${srv.address().port}/`;
const b = await chromium.launch();
const ctx = await b.newContext();
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort());          // 바깥 주소는 막음(이 시험과 상관없음)
const p = await ctx.newPage();
await p.goto(base + "privacy.html");                                     // 같은 주소에서 미리 저장분을 만들어 둠
const other = "singcheck-v1.0.0", old = PREFIX + "v0.0.1";
await p.evaluate(async ([a, c]) => { await (await caches.open(a)).put("/x", new Response("x")); await (await caches.open(c)).put("/y", new Response("y")); }, [other, old]);
await p.goto(base + "index.html");
// 앱은 https 에서만 서비스 워커를 켜므로, 시험에서는 직접 켬
const state = await p.evaluate(() => Promise.race([
  navigator.serviceWorker.register("sw.js").then(r => new Promise(ok => {
    const w = r.installing || r.waiting || r.active;
    if (w && w.state === "activated") return ok("activated");
    w.addEventListener("statechange", () => { if (w.state === "activated" || w.state === "redundant") ok(w.state); });
  })),
  new Promise(ok => setTimeout(() => ok("timeout"), 15000))
]));
check(state === "activated", "서비스 워커가 켜지지 않음: " + state);
await p.waitForTimeout(500);
const keys = await p.evaluate(() => caches.keys());
check(PREFIX && CUR, "sw.js 에서 저장분 이름을 못 찾음");
check(keys.includes(other), `다른 앱 저장분(${other})이 지워짐: ${keys.join(", ")}`);
check(!keys.includes(old), `이 앱의 예전 저장분(${old})이 안 지워짐: ${keys.join(", ")}`);
check(keys.includes(CUR), `새 저장분(${CUR})이 안 만들어짐: ${keys.join(", ")}`);
await b.close(); srv.close();
console.log(problems.join("\n") || "문제 없음");
