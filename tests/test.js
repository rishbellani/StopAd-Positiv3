// Loads the real extension in Chromium against a local server. Run: node tests/test.js
const { chromium } = require("playwright"), http = require("http"), fs = require("fs"), path = require("path"), os = require("os"), assert = require("assert");
const ext = fs.mkdtempSync(path.join(os.tmpdir(), "sap-ext-")), shots = process.argv[2];
fs.cpSync(path.resolve(__dirname, "../extension"), ext, { recursive: true });
// Tests never talk to publik: no app token, and a made-up sign-in.
fs.rmSync(path.join(ext, "publik-app-token.txt"), { force: true });
const signIn = sw => sw.evaluate(async () => { while (!globalThis.chrome?.storage) await new Promise(r => setTimeout(r, 50)); await chrome.storage.local.set({ "publik.install": { key: "pk_test", claimed: true, checkedAt: Date.now() }, "publik.count_use": false }); });
const html = `<body style="overflow:hidden"><h1>Story</h1><p id="promo">promo</p><ins class="adsbygoogle">ad</ins><div id="onetrust-consent-sdk">cookies</div><div id="intercom-container">chat</div><div class="fb-like">like</div><div class="list-ad">x</div><div class="site-ad">s</div><div class="not-here">n</div><div class="kept-here">y</div><div class="kept-elsewhere">z</div><div class="card" id="cardad">Sponsored by X</div><div class="card" id="cardok">Story</div><div class="note" id="notead">Promoted</div><div class="note" id="noteok">Promoted ideas</div>
<script>window.r={};for(const h of ["adnxs.com","scorecardresearch.com","platform.twitter.com","mine.test","listed.test","fine.test"]){fetch("http://"+h+":PORT/x").then(()=>r[h]=1,()=>r[h]=0)}</script>`;
(async () => {
  const srv = http.createServer((q, s) => { s.setHeader("Access-Control-Allow-Origin", "*");
    if (q.url === "/list.txt") return s.end("! c\n||listed.test^\n##.list-ad\n##.kept-here\n##.kept-elsewhere\nnews.test#@#.kept-here\nother.test#@#.kept-elsewhere\n##:-abp-has(x)\nfoo.com##.no\nnews.test##.site-ad\nother.test##.not-here\n/banner-ads/*\n@@/banner-ads/ok^\n||popad.test^$popup\n/ad-landing/*$popup\nnews.test##.card:has-text(Sponsored)\nnews.test#?#.note:-abp-contains(/^Promo(ted)?$/)\nother.test##.card:has-text(Story)\n");
    s.setHeader("Content-Type", "text/html"); s.end(q.url === "/x" ? "ok" : html.replace("PORT", srv.address().port)); }).listen(0);
  const port = srv.address().port, ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "sap-")), {
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chromium" }), headless: true, viewport: { width: 1000, height: 800 }, proxy: undefined,
    args: ["--no-sandbox", "--no-proxy-server", `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--host-resolver-rules=MAP * 127.0.0.1"] });
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker"), id = sw.url().split("/")[2];
  const errs = [], gate = await ctx.newPage(); gate.on("pageerror", e => errs.push(e.message));
  for (const f of ["popup.html", "options.html"]) {
    await gate.goto(`chrome-extension://${id}/${f}`); await gate.locator("publik-gate").waitFor(); await gate.waitForTimeout(300);
    if (shots) await gate.screenshot({ path: `${shots}/gate-${f}.png` });
    assert(!await gate.locator("#toggles").isVisible() && !await gate.locator("#settings, #save").first().isVisible());
  }
  await gate.close(); console.log("ok  popup and settings stay locked until sign-in");
  await signIn(sw);
  const page = await ctx.newPage(); page.on("pageerror", e => errs.push(e.message));
  const visit = async () => { await page.waitForTimeout(500); await page.goto(`http://news.test:${port}/`); await page.waitForFunction(() => Object.keys(r).length === 6); await page.waitForTimeout(700); return page.evaluate(() => r); };
  const vis = q => page.locator(q).isVisible(), ok = m => console.log("ok  " + m);
  let r = await visit();
  assert.deepEqual([r["adnxs.com"], r["scorecardresearch.com"], r["platform.twitter.com"], r["fine.test"]], [0, 0, 1, 1]); ok("ads and trackers blocked, normal requests pass");
  assert(!await vis("ins") && !await vis("#onetrust-consent-sdk") && !await vis("#intercom-container") && await vis(".fb-like")); ok("ad, cookie and chat boxes hidden, social left alone by default");
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).overflowY), "auto"); ok("scrolling unlocked");
  const o = await ctx.newPage(); o.on("pageerror", e => errs.push(e.message)); await o.goto(`chrome-extension://${id}/options.html`);
  await o.check("#t-social"); await o.uncheck("#t-trackers"); r = await visit();
  assert.deepEqual([r["platform.twitter.com"], r["scorecardresearch.com"]], [0, 1]); assert(!await vis(".fb-like")); ok("switches work");
  await o.fill("#blocked", "mine.test\nnot a site"); await o.click("#save"); await o.waitForFunction(() => /except/.test(saved.textContent)); r = await visit(); assert.equal(r["mine.test"], 0); ok("custom blocking works, bad entry reported");
  await o.fill("#url", `http://lists.test:${port}/list.txt`); await o.click("#add"); await o.waitForFunction(() => listmsg.textContent === "List added"); r = await visit(); assert.equal(r["listed.test"], 0); assert(!await vis(".list-ad") && await vis(".kept-here") && !await vis(".kept-elsewhere") && !await vis(".site-ad") && await vis(".not-here"));
  const get = u => page.evaluate(u => fetch(u).then(() => 1, () => 0), u);
  assert.deepEqual([await get(`http://fine.test:${port}/banner-ads/x`), await get(`http://fine.test:${port}/banner-ads/ok`)], [0, 1]); ok("address patterns and exceptions work");
  // Playwright pauses each new tab, so the page that opens one can hang when the extension closes that tab first.
  // Only the test does this. A throwaway page does the opening, and Chrome itself is asked which tabs are left.
  const opens = async (h, js = `void window.open("http://${h}:${port}/x")`) => {
    const w = await ctx.newPage(); await w.goto(`http://news.test:${port}/x`);
    const cdp = await ctx.newCDPSession(w);
    cdp.send("Runtime.evaluate", { expression: js, userGesture: true }).catch(() => {});
    await o.waitForTimeout(900);
    const left = await sw.evaluate(async h => { const t = (await chrome.tabs.query({})).filter(t => ((t.url || "") + (t.pendingUrl || "")).includes(h)); await chrome.tabs.remove(t.map(x => x.id)); return t.length; }, "//" + h);
    w.close().catch(() => {});
    return left;
  };
  assert.deepEqual([await opens("popad.test"), await opens("fine.test")], [0, 1]); ok("ad pop-up tab closed, normal new tab kept");
  const late = h => `{const w=window.open("about:blank");setTimeout(()=>{w.location="http://${h}:${port}/x"},200)}`;
  assert.deepEqual([await opens("popad.test", late("popad.test")), await opens("fine.test", late("fine.test"))], [0, 1]); ok("ad pop-up that opens empty first is closed too");
  assert.deepEqual([await opens("other2.test", `void window.open("http://other2.test:${port}/ad-landing/x")`)], [0]); ok("ad pop-up known by its address is closed");
  assert(!await vis("#cardad") && await vis("#cardok") && !await vis("#notead") && await vis("#noteok")); ok("boxes that say Sponsored hidden, the same boxes without it kept");
  ok("filter list works");
  if (shots) await o.screenshot({ path: shots + "/options.png", fullPage: true });
  await sw.evaluate(async () => { const t = (await chrome.tabs.query({})).find(t => (t.url || "").includes("news.test")); await chrome.tabs.sendMessage(t.id, "pick"); });
  await page.bringToFront(); await page.click("#promo"); await page.waitForTimeout(300); assert(!await vis("#promo")); await visit(); assert(!await vis("#promo")); ok("picked item stays hidden after reload");
  await o.fill("#paused", "news.test"); await o.click("#save"); r = await visit(); assert(Object.values(r).every(Boolean)); assert(await vis("ins") && await vis("#promo")); ok("paused site is untouched");
  await o.locator("#lists .list", { hasText: "lists.test" }).getByRole("button").click(); await o.waitForFunction(() => !lists.textContent.includes("lists.test")); ok("list removed");
  const p = await ctx.newPage(); p.on("pageerror", e => errs.push(e.message)); await p.setViewportSize({ width: 330, height: 560 }); await p.goto(`chrome-extension://${id}/popup.html`); await p.waitForTimeout(300); if (shots) await p.screenshot({ path: shots + "/popup.png" });
  // The popup, told that the news page is the active tab: resume, then pause.
  const popup = async () => { const q = await ctx.newPage(); q.on("pageerror", e => errs.push(e.message)); await q.setViewportSize({ width: 330, height: 640 });
    await q.addInitScript(() => { const real = chrome.tabs.query.bind(chrome.tabs); chrome.tabs.query = async () => (await real({})).filter(t => (t.url || "").includes("news.test")); window.close = () => {}; });
    await q.goto(`chrome-extension://${id}/popup.html`); await q.waitForFunction(() => pause.textContent); return q; };
  let q = await popup(); await q.click("#pause"); await q.waitForTimeout(600); r = await visit(); assert.equal(r["adnxs.com"], 0);
  q = await popup(); if (shots) await q.screenshot({ path: shots + "/popup-site.png" });
  await q.click("#unhide"); await q.waitForTimeout(300); assert(await vis("#promo"));
  await q.click("#pause"); await q.waitForTimeout(600); r = await visit(); assert.equal(r["adnxs.com"], 1); ok("popup resume, unhide and pause work");
  // A new version: the worker asks the download page once a day, the popup tells the person.
  const now = await sw.evaluate(() => chrome.runtime.getManifest().version), asked = v => sw.evaluate(async v => {
    const real = fetch; let url = "";
    globalThis.fetch = (u, o) => String(u).endsWith("version.json") ? (url = String(u), Promise.resolve(new Response(JSON.stringify({ version: v })))) : real(u, o);
    await chrome.storage.local.remove("newest"); await chrome.alarms.create("lists", { when: Date.now() });
    for (let i = 0; i < 30 && !url; i++) await new Promise(r => setTimeout(r, 100));
    await new Promise(r => setTimeout(r, 200)); globalThis.fetch = real; return [url, (await chrome.storage.local.get("newest")).newest?.version];
  }, v);
  const shown = async () => { const q = await popup(), is = await q.locator("#update").isVisible(), text = await q.locator("#update b").innerText().catch(() => ""); if (shots && is) await q.screenshot({ path: shots + "/popup-update.png" }); await q.close(); return is && text; };
  const A = "https://rishbellani.github.io/StopAd-Positiv3/version.json";
  assert.deepEqual(await asked(now), [A, now]); assert.equal(await shown(), false);
  assert.deepEqual(await asked("1.10.0"), [A, "1.10.0"]); assert.equal(await shown(), "Version 1.10.0 is ready");
  assert.deepEqual(await asked("0.9.9"), [A, "0.9.9"]); assert.equal(await shown(), false);
  assert.deepEqual(await asked("<b>9</b>"), [A, undefined]); assert.equal(await shown(), false); ok("popup tells about a newer version, and only then");
  assert.equal(await page.evaluate(() => typeof chrome === "undefined" || !chrome.storage), true);
  const sent = []; await ctx.route("https://publikhq.com/api/report", r => { sent.push(r.request().postData() || r.request().postDataBuffer().toString("latin1")); return r.fulfill({ json: { ok: true, statusPath: "/reports/test" } }); });
  const [rep] = await Promise.all([ctx.waitForEvent("page"), o.getByRole("button", { name: "Report a Bug" }).click()]); rep.on("pageerror", e => errs.push(e.message));
  await rep.locator("textarea").first().fill("The test found a bug on a page."); if (shots) await rep.screenshot({ path: shots + "/report.png" });
  await rep.getByRole("button", { name: "Send Report" }).click(); await rep.getByText("Report sent").first().waitFor({ timeout: 5000 });
  assert(sent.length === 1 && sent[0].includes("stop-ad-positive") && sent[0].includes("The test found a bug")); ok("bug report opens and sends");
  assert.deepEqual(errs, []); ok("no script errors"); await ctx.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
