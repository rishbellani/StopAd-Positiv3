// Checks the YouTube rules on a made-up page with the same element names. Run: node tests/youtube.js
const { chromium } = require("playwright"), fs = require("fs"), path = require("path"), os = require("os"), assert = require("assert");
const ext = fs.mkdtempSync(path.join(os.tmpdir(), "sap-ext-"));
fs.cpSync(path.resolve(__dirname, "../extension"), ext, { recursive: true });
// Tests never talk to publik: no app token, and a made-up sign-in.
fs.rmSync(path.join(ext, "publik-app-token.txt"), { force: true });
const signIn = sw => sw.evaluate(async () => { while (!globalThis.chrome?.storage) await new Promise(r => setTimeout(r, 50)); await chrome.storage.local.set({ "publik.install": { key: "pk_test", claimed: true, checkedAt: Date.now() }, "publik.count_use": false }); });
const player = JSON.stringify({ videoDetails: { title: "v", videoId: "abc", lengthSeconds: "600" }, adPlacements: [1], adSlots: [1], playerAds: [1] });
const html = `<script>var ytInitialPlayerResponse = ${player};</script><div class="html5-video-player" id="mp"><video></video></div><div id="label"><ytd-rich-item-renderer id="lab"><span>Sponsored</span></ytd-rich-item-renderer></div>
<div id="shorts-inner-container"><div id="w1"><ytd-reel-video-renderer id="s1">short one</ytd-reel-video-renderer></div>
<div id="w2"><ytd-reel-video-renderer id="ad"><ytd-ad-slot-renderer>Sponsored</ytd-ad-slot-renderer></ytd-reel-video-renderer></div>
<div id="w3"><ytd-reel-video-renderer id="s2">short two</ytd-reel-video-renderer></div></div>
<ytd-rich-item-renderer id="feedad"><ytd-ad-slot-renderer>Sponsored</ytd-ad-slot-renderer></ytd-rich-item-renderer><ytd-rich-item-renderer id="feed">video</ytd-rich-item-renderer>`;
(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "sap-")), { ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chromium" }), headless: true,
    args: ["--no-sandbox", `--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
  if (!ctx.serviceWorkers()[0]) await ctx.waitForEvent("serviceworker");
  await signIn(ctx.serviceWorkers()[0]);
  for (let i = 0; i < 40 && !await ctx.serviceWorkers()[0].evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).length); i++) await new Promise(r => setTimeout(r, 100));
  await ctx.route("**/*", r => r.fulfill({ contentType: "text/html", body: html }));
  const page = await ctx.newPage(), vis = q => page.locator(q).isVisible();
  await page.goto("https://www.youtube.com/shorts/x"); await page.waitForTimeout(600);
  assert(!await vis("#w2") && !await vis("#feedad")); console.log("ok  sponsored Short and feed ad hidden");
  assert(await vis("#s1") && await vis("#s2") && await vis("#feed")); console.log("ok  normal videos untouched");
  assert(!await vis("#lab")); console.log("ok  post marked only by a Sponsored label hidden");
  const r = await page.evaluate(async player => {
    const v = document.querySelector("video"); let t = 0;
    Object.defineProperty(v, "duration", { configurable: true, get: () => 30 }); Object.defineProperty(v, "currentTime", { configurable: true, get: () => t, set: x => { t = x; } });
    const wait = () => new Promise(r => setTimeout(r, 500));
    await wait(); const normal = [t, v.muted];
    mp.classList.add("ad-showing"); await wait(); const during = [t, v.muted];
    mp.classList.remove("ad-showing"); await wait();
    return { first: Object.keys(ytInitialPlayerResponse), parsed: Object.keys(JSON.parse(player)), json: Object.keys(await new Response(player).json()),
      shorts: JSON.parse('{"entries":[{"command":{"reelWatchEndpoint":{"adClientParams":{"isAd":true}}}},{"command":{"reelWatchEndpoint":{}}}]}').entries.length, normal, during, after: v.muted };
  }, player);
  assert.deepEqual([r.first, r.parsed, r.json], [["videoDetails"], ["videoDetails"], ["videoDetails"]]); assert.equal(r.shorts, 1); console.log("ok  ad schedule removed from player data");
  assert.deepEqual([r.normal, r.during, r.after], [[0, false], [30, true], false]); console.log("ok  an ad that starts anyway is muted and skipped, normal video untouched");
  const q = await page.evaluate(async () => {
    history.replaceState(0, "", "/watch?v=abc");
    const v = document.querySelector("video"); let t = 0, d = NaN, at = 0;
    Object.defineProperty(v, "duration", { configurable: true, get: () => d }); Object.defineProperty(v, "currentTime", { configurable: true, get: () => t, set: x => { t = x; at = performance.now(); } });
    const wait = ms => new Promise(r => setTimeout(r, ms)), slow = [];
    for (let i = 0; i < 8; i++) { t = at = 0; d = NaN; mp.classList.add("ad-showing"); await wait(30 + i * 23); d = 15; const s = performance.now(); v.dispatchEvent(new Event("loadedmetadata")); await wait(250); slow.push(at ? Math.round(at - s) : 999); mp.classList.remove("ad-showing"); await wait(20); }
    t = 5; d = 600.2; mp.classList.add("ad-showing"); v.dispatchEvent(new Event("loadedmetadata")); await wait(500); mp.classList.remove("ad-showing"); await wait(250);
    return { worst: Math.max(...slow), own: t, muted: v.muted };
  });
  assert(q.worst < 50, `skip took ${q.worst} ms`); console.log("ok  an ad is skipped the moment it is ready");
  assert.deepEqual([q.own, q.muted], [5, false]); console.log("ok  the person's own video is never skipped");
  // YouTube adds videos while you scroll, so check one that arrives later.
  await page.evaluate(() => { const d = document.createElement("div"); d.id = "late"; d.innerHTML = "<ytd-reel-video-renderer><ytd-ad-slot-renderer>Sponsored</ytd-ad-slot-renderer></ytd-reel-video-renderer>"; document.getElementById("shorts-inner-container").append(d); });
  assert(!await vis("#late")); console.log("ok  ad added while scrolling hidden");
  await page.evaluate(() => { const d = document.createElement("div"); d.id = "more"; d.innerHTML = '<ytd-rich-item-renderer id="m1"><b>new video</b></ytd-rich-item-renderer><ytd-rich-item-renderer id="m2"><b>Spons</b></ytd-rich-item-renderer>'; document.body.append(d); setTimeout(() => { m2.firstChild.firstChild.data = "Sponsored"; }, 300); });
  await page.waitForTimeout(900); assert(await vis("#m1") && !await vis("#m2")); console.log("ok  post that gets its Sponsored label late hidden");
  await page.goto("https://other.example/"); await page.waitForTimeout(600); assert(await vis("#w2")); console.log("ok  other sites unaffected");
  await ctx.close();
})().catch(e => { console.error(e); process.exit(1); });
