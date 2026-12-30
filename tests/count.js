// Checks the number of ads and trackers. Run: node tests/count.js
const { chromium } = require("playwright"), http = require("http"), fs = require("fs"), path = require("path"), os = require("os"), assert = require("assert");
const ext = fs.mkdtempSync(path.join(os.tmpdir(), "sap-ext-"));
fs.cpSync(path.resolve(__dirname, "../extension"), ext, { recursive: true });
fs.rmSync(path.join(ext, "publik-app-token.txt"), { force: true }); // tests never talk to publik
const slot = '<ins class="adsbygoogle"></ins>', img = (h, p) => `<img src="http://${h}:PORT/${p}">`;
const again = u => `<script>for(let i=0;i<6;i++)setTimeout(()=>{new Image().src="http://${u}?try="+i;},i*100)</script>`;
const player = JSON.stringify({ videoDetails: { videoId: "abc" }, adPlacements: [1] }), other = player.replace("abc", "next");
const holders = '<ytd-ad-slot-renderer></ytd-ad-slot-renderer><div id="masthead-ad"></div><div id="player-ads"></div>';
const pages = {
  "/boxes": slot + slot + `<div id="div-gpt-ad-1">${slot}${slot}</div>` + again("adnxs.com:PORT/a.gif") + again("scorecardresearch.com:PORT/t") + again("hotjar.com:PORT/t"),
  "/pictures": img("adnxs.com", "1.gif") + img("pubmatic.com", "2.gif") + again("adnxs.com:PORT/1.gif"),
  "/script": '<script src="http://adnxs.com:PORT/x.js"></script>',
  "/chat": '<script src="http://intercom.io:PORT/x.js"></script>',
  "/clean": "<p>hello</p>",
  "/watch": `<script>var ytInitialPlayerResponse=${player};JSON.parse('${player}');JSON.parse('${other}')</script>${holders}<div class="html5-video-player" id="mp"><video></video></div>`,
  "/feed": `${holders}<ytd-rich-item-renderer><ytd-ad-slot-renderer><a href="#">Sponsored thing</a></ytd-ad-slot-renderer></ytd-rich-item-renderer><ytd-rich-item-renderer>video</ytd-rich-item-renderer>`
};
(async () => {
  const srv = http.createServer((q, s) => { s.setHeader("Content-Type", "text/html"); s.end("<body>" + (pages[q.url.split("?")[0]] || "ok").replaceAll("PORT", srv.address().port)); }).listen(0), port = srv.address().port;
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "sap-")), { ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chromium" }), headless: true,
    args: ["--no-sandbox", "--no-proxy-server", `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--host-resolver-rules=MAP * 127.0.0.1"] });
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker");
  await sw.evaluate(async () => { while (!globalThis.chrome?.scripting) await new Promise(r => setTimeout(r, 50)); await chrome.storage.local.set({ "publik.install": { key: "pk_test", claimed: true, checkedAt: Date.now() }, "publik.count_use": false }); while (!(await chrome.scripting.getRegisteredContentScripts()).length) await new Promise(r => setTimeout(r, 50)); });
  const id = sw.url().split("/")[2], page = await ctx.newPage(), ask = await ctx.newPage(), errs = [];
  for (const p of [page, ask]) p.on("pageerror", e => errs.push(e.message));
  await ask.goto(`chrome-extension://${id}/report.html`);
  await ctx.route("https://www.youtube.com/**", r => r.fulfill({ contentType: "text/html", body: "<body>" + pages[new URL(r.request().url()).pathname] }));
  const read = async () => { await page.waitForTimeout(1900); return ask.evaluate(async () => { const t = (await chrome.tabs.query({})).find(t => /news\.test|youtube/.test(t.url)); const n = await chrome.runtime.sendMessage({ do: "counts", tabId: t.id }); return [n.ads, n.trackers, await chrome.action.getBadgeText({ tabId: t.id })]; }); };
  const go = async p => { await page.goto(p.startsWith("http") ? p : `http://news.test:${port}${p}`); return read(); };
  const is = (got, want, what) => { assert.deepEqual(got, want, `${what}: got ${JSON.stringify(got)}`); console.log("ok  " + what); };
  is(await go("/boxes"), [3, 2, "3"], "3 ad boxes and 2 trackers, although each was requested 6 times");
  is(await go("/pictures"), [2, 0, "2"], "2 ad pictures, retries counted once");
  is(await go("/script"), [1, 0, "1"], "an ad script alone counts as 1");
  is(await go("/chat"), [0, 0, ""], "a blocked chat widget is not an ad");
  is(await go("/clean"), [0, 0, ""], "a page with no ads shows no number");
  is(await go("https://www.youtube.com/watch?v=abc"), [1, 0, "1"], "YouTube video ad counted once, empty holders and the next video not counted");
  await page.evaluate(() => mp.classList.add("ad-showing")); await page.waitForTimeout(400); await page.evaluate(() => mp.classList.remove("ad-showing"));
  is(await read(), [1, 0, "1"], "the same ad skipped later is still 1");
  is(await go("https://www.youtube.com/feed"), [1, 0, "1"], "sponsored video in the YouTube feed counted");
  await go("/boxes");
  await sw.evaluate(() => chrome.storage.local.set({ paused: ["news.test"] })); await page.waitForTimeout(400);
  is(await go("/boxes"), [0, 0, ""], "a paused site counts nothing");
  await sw.evaluate(() => chrome.storage.local.set({ paused: [] })); await page.waitForTimeout(400); await go("/boxes");
  const cdp = await ctx.browser()?.newBrowserCDPSession() ?? await ctx.newCDPSession(ask); // Chrome puts the worker to sleep all the time
  const { targetInfos } = await cdp.send("Target.getTargets"), w = targetInfos.find(t => t.type === "service_worker" && t.url.includes(id));
  if (w) { await cdp.send("Target.closeTarget", { targetId: w.targetId }).catch(() => {}); await page.waitForTimeout(500); }
  is(await read(), [3, 2, "3"], "the number survives the worker going to sleep" + (w ? "" : " (NOT TESTED)"));
  assert.deepEqual(errs, []); await ctx.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
