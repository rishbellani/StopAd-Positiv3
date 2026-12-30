// publik.ext.js — Sign in with publik, usage counting, and publik API as one provider option, in a Manifest V3 extension.
// 1. In the service worker, at the top level: `background()`. It opens the sign-in page after the install.
// 2. In each page of the extension (popup, side panel, options), before anything of your own: `await ensureSignedIn()`. It
//    a. loads or provisions this browser's publik key (POST /api/v1/installs), kept in chrome.storage.local;
//    b. shows Sign in with publik until GET /api/v1/wallet says "claimed" (no other way past it);
//    c. when USES_AI: uses the publik account for AI, with no pay screen (setChoice() changes it);
//    d. counts the use: app_opened now, active_session every 30 minutes while the person uses it (POST /api/v1/telemetry).
// 3. In a content script: never this file. Send a message: `await chrome.runtime.sendMessage({ publik: "use" })` gives { signedIn }.
// 4. On the page of your bug report: never ensureSignedIn(), because a person who cannot sign in must be able to report that.
// A popup closes when it loses the focus and a service worker stops after 30 seconds, so nothing here lives in memory only.

export const APP_SLUG = "stop-ad-positive";
/** false: the extension calls no model. It still signs in and counts users; it stores no choice. */
export const USES_AI = false;
/** true: content scripts cannot read chrome.storage.local, so no web page can ever reach the key (Chrome 140 or later). false: only when a content script of yours must read it. */
// Chrome 140 and later lock it. Older versions cannot, so there our content script simply never touches the storage.
export const LOCK_STORAGE = Number(navigator.userAgent.match(/Chrome\/(\d+)/)?.[1] ?? 0) >= 140;
const ORIGIN = "https://publikhq.com";
export const DEFAULT_BASE_URL = `${ORIGIN}/api/v1`;
/** Ask for a tier, never a vendor model name. */
export const MODELS = { fast: "publik-fast", balanced: "publik-balanced", smart: "publik-smart" };
/** The files next to this one, at the root of the extension. report.html is the page of your bug report. */
const PAGE = "publik.html", TOKEN_FILE = "publik-app-token.txt", REPORT_PAGE = "report.html";
/** One use ends after 30 minutes with no use. active_session: at most every 30 minutes. */
export const TELEMETRY_INTERVAL_SECONDS = 1_800;
const USE_MS = TELEMETRY_INTERVAL_SECONDS * 1000, RECHECK_MS = 10 * 60_000, MINUTE = 60_000;
const INSTALL = "publik.install", TELEMETRY_ID = "publik.telemetry_install_id", COUNT_USE = "publik.count_use", USE = "publik.use", BROWSER_DNT = "publik.browser_dnt", ASKED = "publik.asked_at", ENDED = "publik.ended_keys";
/** In chrome.storage.session: the tab that opened last, the press of Sign in with publik in a popup, and when publik's sign-in opened last. */
const TAB = "publik.tab", START = "publik.start", SIGNING_IN = "publik.signing_in";
const UNREACHABLE = "publik is not reachable. Check your connection.";
const OLD_BROWSER = "This browser cannot keep the sign-in safe. Update your browser to version 140 or later.";
const NOT_ENDED = "You are signed out in this browser. publik does not know it yet. The extension tells it the next time it has a connection.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// ---------- storage: chrome.storage.local only ----------
let access = null;
/** The storage of the extension. It throws in a content script: a web page's process must never hold the key. */
async function store() {
  if (!chrome.runtime.getURL("").startsWith(`${self.location.origin}/`)) throw new Error("publik.ext.js runs in the service worker or in a page of the extension, never in a content script.");
  if (!chrome.storage) throw new Error('Add "storage" to "permissions" in manifest.json.');
  // The browser keeps the level over an update of the extension, so false sets the open level again.
  access ??= (async () => chrome.storage.local.setAccessLevel({ accessLevel: LOCK_STORAGE ? "TRUSTED_CONTEXTS" : "TRUSTED_AND_UNTRUSTED_CONTEXTS" }))()
    .catch(() => { if (LOCK_STORAGE) { access = null; throw new Error(OLD_BROWSER); } }); // before Chrome 140 it is always open: no key goes in
  await access;
  return chrome.storage.local;
}
const get = async (key) => (await (await store()).get(key))[key];
const set = async (key, value) => (await store()).set({ [key]: value });
const remove = async (...keys) => (await store()).remove(keys);
/** One at a time over every page and the service worker of the extension: two windows never make two keys or two events. */
const alone = (job) => navigator.locks.request("publik", job);
/** Milliseconds since `t`; Infinity when there is none, or when the clock went back. */
const ago = (t) => (t > 0 && t <= Date.now() ? Date.now() - t : Infinity);

/** The stored key, or null. claimed: a person signed in with it. checkedAt: when publik said so last. */
async function load() {
  const s = await get(INSTALL);
  return s && typeof s.key === "string" && s.key.startsWith("pk_") ? s : null;
}
/** Change the stored key, only when it is still the same key (another window can sign out in between). */
const patch = (key, change) => alone(async () => { const s = await load(); if (s?.key === key) await set(INSTALL, { ...s, ...change }); });
/** Forget the key, only when it is still the same key. */
const forget = (key) => alone(async () => { if ((await load())?.key === key) await remove(INSTALL, USE); });
/** The key for the page of your bug report, also before the sign-in. It shows no gate. null: this browser has none yet. */
export const publikKey = async () => (await load())?.key ?? null;
/** The person's answer to the plan screen. Settings call it to change the answer; null asks again at the next start. */
export async function setChoice(choice) { const s = await load(); if (s) await patch(s.key, { choice }); }

// ---------- publik ----------
const page = (url, path) => (typeof url === "string" && url.startsWith(`${ORIGIN}${path}`) && !/[\s\\]/.test(url) ? url : null);
/** publik's own answer, or a throw: no connection, no answer in time, a page that is not publik's JSON (a captive portal), 408, 429 or 5xx. */
async function call(path, { key, body, ms }) {
  const res = await fetch(`${ORIGIN}${path}`, { method: body ? "POST" : "GET", credentials: "omit", signal: AbortSignal.timeout(ms),
    headers: { ...(body ? { "content-type": "application/json" } : {}), ...(key ? { authorization: `Bearer ${key}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const b = await res.json().catch(() => null);
  if (res.status === 408 || res.status >= 500 || !b || typeof b !== "object") throw new Error(UNREACHABLE);
  if (!res.ok && typeof b.error?.type !== "string" && typeof b.error?.message !== "string") throw new Error(UNREACHABLE);
  return { status: res.status, b, message: b.error?.message ?? null };
}
/** publik knows macos, windows, linux, ios, android and web. ChromeOS ("cros") and every other system count as linux. */
async function computer() {
  const p = await chrome.runtime.getPlatformInfo();
  const os = { mac: "macos", win: "windows", android: "android" }[p.os] ?? "linux", arch = { arm64: "arm64", "x86-64": "x64" }[p.arch];
  const name = { mac: "Mac", win: "Windows", android: "Android", cros: "ChromeOS" }[p.os] ?? "Linux";
  return { os, ...(arch ? { arch } : {}), name };
}
const version = () => chrome.runtime.getManifest().version;

/** POST /api/v1/installs: this browser's publik key. A window that comes second gets the key of the first. */
const provision = () => alone(async () => {
  const saved = await load();
  if (saved) return { ok: true, stored: saved };
  const token = await fetch(chrome.runtime.getURL(TOKEN_FILE)).then((r) => (r.ok ? r.text() : ""), () => "");
  if (!token.trim().startsWith("pat_")) return { ok: false, message: "This build has no publik app token. Ask the developer for a new build." };
  const { name, ...system } = await computer();
  let r;
  try {
    r = await call("/api/v1/installs", { ms: 15_000, body: { app_token: token.trim(), app_slug: APP_SLUG, app_version: version(), ...system,
      device_name: `Browser on ${name}`, install_id: crypto.randomUUID(), disclosure_version: 1, dialects: ["chat_completions"] } });
  } catch { return { ok: false }; }
  if (r.status === 201 && typeof r.b.key === "string" && r.b.key.startsWith("pk_")) {
    const stored = { key: r.b.key, claimed: false, choice: null, embedUrl: page(r.b.embed_url, "/embed/claim/") };
    await set(INSTALL, stored); // the key is saved before anything else sees it
    return { ok: true, stored };
  }
  if (r.status === 401) return { ok: false, message: "This app token is not valid. Ask the developer for a new build." };
  if (r.status === 429) return { ok: false, message: "Too many computers on this network signed in to publik in the last hour. Try again later." };
  return { ok: false, message: r.message ?? `publik could not set up this browser (${r.status}).` };
});

/** GET /api/v1/wallet. A 401 or 403 counts (the key is gone) only with publik's own JSON error. Throws when publik does not answer. */
export async function readWallet(key, ms = 15_000) {
  const { status, b, message } = await call("/api/v1/wallet", { key, ms });
  if (status === 401 || status === 403) return { status, message, wallet: null };
  if (status !== 200 || typeof b.claim_state !== "string") throw new Error(UNREACHABLE);
  return { status, message: null, wallet: { claimed: b.claim_state === "claimed", embedUrl: page(b.embed_url, "/embed/claim/"), planUrl: page(b.plan_embed_url, "/embed/plan/"),
    handle: typeof b.account?.handle === "string" ? b.account.handle : null, plan: b.plan ?? { kind: "none", label: null }, balanceMicros: b.balance_micros ?? 0 } };
}

/**
 * Who is signed in, with no screen. `mint`: make a key when there is none (a page does; the service worker only looks).
 * A browser that signed in before opens at once for 10 minutes after the last check, and also when publik does not answer.
 */
async function check(mint) {
  for (let refused = 0; ; ) {
    let stored = await load();
    if (!stored) {
      if (!mint) return { state: "signed_out" };
      const p = await provision();
      if (!p.ok) return { state: "unreachable", message: p.message };
      stored = p.stored;
    }
    if (stored.claimed && ago(stored.checkedAt) < RECHECK_MS) return { state: "signed_in", stored, offline: false };
    if (!stored.claimed && !mint) { // a content script can ask at each page load: look at most once a minute, or each 3 seconds while a person signs in
      const signingIn = ago((await chrome.storage.session.get(SIGNING_IN))[SIGNING_IN]) < 10 * MINUTE;
      if (ago(await get(ASKED)) < (signingIn ? 3_000 : MINUTE)) return { state: "signed_out" };
      await set(ASKED, Date.now());
    }
    let r;
    try { r = await readWallet(stored.key, stored.claimed ? 4_000 : 15_000); } catch { return stored.claimed ? { state: "signed_in", stored, offline: true } : { state: "unreachable" }; }
    if (!r.wallet) { // publik refused the key: forget it, and make a new one, once
      await forget(stored.key);
      if (mint && ++refused < 2) continue;
      return { state: mint ? "unreachable" : "signed_out", lost: stored.claimed, message: r.message ?? "publik did not accept the key of this browser." };
    }
    const w = r.wallet;
    if (w.claimed) await patch(stored.key, { claimed: true, checkedAt: Date.now(), handle: w.handle, ...(USES_AI && !stored.choice ? { choice: "publik" } : {}) });
    else if (stored.claimed) await patch(stored.key, { claimed: false });
    stored = (await load()) ?? stored;
    return { state: w.claimed ? "signed_in" : "signed_out", stored, wallet: w, offline: false };
  }
}

/** Is a person signed in? For the service worker, which has no screen. When publik took the key back, it opens the sign-in page, one time. */
export async function signedIn() {
  const c = await check(false);
  if (c.lost) await openPublik();
  return c.state === "signed_in";
}
/** Sign out in this browser: forget the key, and end it at publik. Each open page of the extension shows Sign in with publik again. */
export async function signOut() {
  await alone(async () => {
    const s = await load();
    if (!s) return;
    await set(ENDED, [...((await get(ENDED)) ?? []), s.key]); // until publik has heard it
    await remove(INSTALL, USE);
  });
  await endKeys();
}
/** End the keys of a sign-out at publik (POST /api/v1/installs/revoke). With no connection they wait for the next start. True: one still waits. */
async function endKeys() {
  let waits = false;
  for (const key of (await get(ENDED)) ?? []) {
    const r = await fetch(`${ORIGIN}/api/v1/installs/revoke`, { method: "POST", credentials: "omit", keepalive: true, signal: AbortSignal.timeout(5_000), headers: { authorization: `Bearer ${key}` } }).catch(() => null);
    const dead = r?.status === 204 || (r?.status === 401 && typeof (await r.json().catch(() => null))?.error?.type === "string"); // 401: it ended before
    if (!dead) { waits = true; continue; }
    await alone(async () => { const rest = ((await get(ENDED)) ?? []).filter((k) => k !== key); await (rest.length ? set(ENDED, rest) : remove(ENDED)); });
  }
  return waits;
}

// ---------- the service worker ----------
/**
 * Call it once at the top level of the service worker. It opens the sign-in page after the install, and it answers your content scripts.
 * With no popup, a click on the icon opens the sign-in, and publik's account page once the person is signed in.
 * iconOpensPublik false: your icon does a job of its own, so a signed-in click opens nothing here.
 */
export function background({ iconOpensPublik = true } = {}) {
  void endKeys().catch(() => undefined);
  const known = () => signedIn().catch(() => false);
  chrome.runtime.onInstalled.addListener(({ reason }) => { if (reason === "install" || reason === "update") void check(false).catch(() => null).then((c) => { if (c?.state !== "signed_in") return openPublik(); }); });
  chrome.action?.onClicked.addListener(() => void known().then(async (yes) => { if (!yes || iconOpensPublik) await openPublik(); if (yes) await countUse(); }));
  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    const ask = sender.id === chrome.runtime.id ? message?.publik : null;
    if (!["use", "state", "sign_in", "account", "report"].includes(ask)) return undefined; // not ours: your own listener answers
    void (async () => {
      if (ask === "report") await openReport();
      // A report asks only this browser: known() can open the sign-in, over the report.
      const yes = ask === "report" ? (await load().catch(() => null))?.claimed === true : await known();
      reply({ signedIn: yes }); // never the key
      if (ask === "account" || (ask === "sign_in" && !yes)) await openPublik();
      if (ask === "use" && yes) await countUse();
    })();
    return true;
  });
}
/** Open a page of the extension in a tab, or show the tab that has it. A new tab has no address yet, so its number counts for 10 seconds. */
const openTab = (file) => navigator.locks.request("publik.tab", async () => {
  const url = chrome.runtime.getURL(file), last = (await chrome.storage.session.get(TAB))[TAB];
  const [open] = (await chrome.runtime.getContexts?.({ contextTypes: ["TAB"], documentUrls: [url] }).catch(() => [])) ?? [];
  const id = open?.tabId ?? (last?.url === url && ago(last.at) < 10_000 ? last.id : null);
  const tab = id === null ? null : await chrome.tabs.update(id, { active: true }).catch(() => null);
  if (tab) return void (await chrome.windows.update(tab.windowId, { focused: true }));
  const made = await chrome.tabs.create({ url });
  await chrome.storage.session.set({ [TAB]: { id: made.id, url, at: Date.now() } });
});
/** Open publik's page of this extension in a tab: the sign-in, then the account (count app use, sign out). view "plan": the plans. */
export const openPublik = (view = "") => openTab(PAGE + (view ? `?view=${view}` : ""));
/** Open the page of your bug report in a tab. A popup closes too soon for it. */
export const openReport = () => openTab(REPORT_PAGE);

// ---------- the gate ----------
/** The words of the gate. The same in every publik module. `tab`: the sign-in opens in a tab (a popup closes too soon for it). */
export function gateScreen(id, w = null, note = null, message = null, tab = false) {
  if (id === "unreachable") return { id, title: "Sign in with publik", body: message ?? UNREACHABLE, note, buttons: [{ action: "retry", label: "Retry" }] };
  if (id === "sign_in") return { id, title: "Sign in with publik", note, buttons: [{ action: "sign_in", label: "Sign in with publik" }],
    body: tab ? "This app uses your publik account. Click Sign in with publik, then sign in in the tab that opens." : "This app uses your publik account. Click Sign in with publik and sign in here." };
  const who = w?.handle ? `You are signed in as @${w.handle}.` : "You are signed in to publik.";
  if (id === "account") return { id, title: "You are signed in", note, body: `${who} ${chrome.runtime.getManifest().name} is ready. You can close this tab.`, buttons: [{ action: "sign_out", label: "Sign out", quiet: true }] };
  if (!w || (w.plan.kind === "none" && w.balanceMicros === 0)) return { id, title: "Choose how to pay for AI", note,
    body: `${who} This app uses AI. Get a publik plan, or use your own key.`, buttons: [{ action: "get_plan", label: "Get a plan" }, { action: "own_key", label: "Use my own key", quiet: true }] };
  return { id, title: "Connect your plan", note, body: `${who} ${w.plan.kind === "plan" ? `Your plan: ${w.plan.label ?? "publik"}.` : "You have publik use ready."} Connect it to use AI in this app, or use your own key.`,
    buttons: [{ action: "connect", label: "Connect your plan" }, { action: "own_key", label: "Use my own key", quiet: true }] };
}

const LOOK = `:host{all:initial;display:block;position:relative;box-sizing:border-box;color-scheme:light dark;--ink:#151824;--fog:#50566a;--paper:#fff;--line:#dfe3ec;--on:#fff;--blue:#315cf5;font:15px/1.5 Figtree,system-ui,sans-serif;color:var(--ink);background:var(--paper)}
@media(prefers-color-scheme:dark){:host{--ink:#f2f4fa;--fog:#aab1c4;--paper:#151824;--line:#363c50;--on:#151824;--blue:#a9b9ff}}
main{box-sizing:border-box;margin:0 auto;padding:24px;max-width:460px;display:flex;flex-direction:column;gap:12px}.popup{width:360px}.full{min-height:100vh;justify-content:center}
header{display:flex;align-items:center;gap:8px;padding-right:36px}img{flex:none;width:24px;height:24px}b{min-width:0;overflow-wrap:anywhere}small{font-size:13px;font-weight:700;color:var(--blue)}h1{margin:0;font-size:24px;line-height:1.2;font-weight:700;outline:0}p{margin:0;color:var(--fog);overflow-wrap:anywhere}.note{font-size:14px}
button{font:inherit;font-weight:700;padding:12px 20px;border-radius:10px;border:1px solid var(--ink);background:var(--ink);color:var(--on);cursor:pointer}button:hover{background:#315cf5;border-color:#315cf5;color:#fff}
button.quiet{background:none;color:var(--ink);border-color:var(--line)}button:focus-visible,input:focus-visible{outline:2px solid #315cf5;outline-offset:2px}label{display:flex;gap:8px;align-items:center}input{width:18px;height:18px;margin:0;accent-color:#315cf5}
iframe{display:block;box-sizing:border-box;width:100%;height:min(720px,calc(100vh - 150px));min-height:420px;border:1px solid var(--line);border-radius:16px;background:#fff;color-scheme:light}`;
const sheet = (css) => { const s = new CSSStyleSheet(); s.replaceSync(css); return s; };
const isPopup = () => chrome.extension?.getViews?.({ type: "popup" }).includes(window) ?? false;
const make = (tag, text, props = {}) => Object.assign(document.createElement(tag), text === null ? {} : { textContent: text }, props);
/** This page is publik.html. */
const own = () => document.documentElement.hasAttribute("data-publik-page");

/** The bug button (36 x 36, the color of the text around it). Each screen of this module has it; put one at the top right of your popup, side panel and options page. */
export function bugButton() {
  const b = make("button", null, { type: "button", title: "Report a Bug", onclick: () => void openReport() });
  const [svg, path] = ["svg", "path"].map((tag) => document.createElementNS("http://www.w3.org/2000/svg", tag));
  for (const [k, v] of Object.entries({ viewBox: "0 0 24 24", width: 20, height: 20, fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) svg.setAttribute(k, v);
  path.setAttribute("d", "M8 12a4 4 0 0 1 8 0v4a4 4 0 0 1-8 0Z M12 12v8 M9.5 8.3a2.5 2.5 0 0 1 5 0 M8 14H3.5 M20.5 14H16 M8.3 10.8 5 8.5 M15.7 10.8 19 8.5 M8.5 17.8 5.5 20 M15.5 17.8l3 2.2");
  svg.append(path);
  b.append(svg);
  b.setAttribute("aria-label", "Report a Bug");
  b.style.cssText = "box-sizing:border-box;display:flex;flex:none;align-items:center;justify-content:center;width:36px;height:36px;margin:0;padding:0;border:0;border-radius:50%;background:color-mix(in srgb,currentColor 12%,transparent);color:inherit;cursor:pointer";
  return b;
}

/** Draws over the page: your own content is hidden from the first moment, and comes back at close(). Its own shadow root, so your CSS and the page's CSP do not touch it. */
function screens() {
  const host = document.createElement("publik-gate"), root = host.attachShadow({ mode: "closed" });
  const hide = sheet("body>:not(publik-gate){visibility:hidden!important}");
  const cover = sheet("html,body{margin:0!important;padding:0!important;width:auto!important;min-width:0!important}body>:not(publik-gate){display:none!important}");
  root.adoptedStyleSheets = [sheet(LOOK)];
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, hide];
  const draw = (...parts) => {
    const main = make("main", null, { className: isPopup() ? "popup" : "full" }), head = make("header", null);
    const { name, icons } = chrome.runtime.getManifest(), icon = Object.values(icons ?? {}).at(-1); // the largest
    head.append(...(icon ? [make("img", null, { src: chrome.runtime.getURL(icon), alt: "" })] : []), make("b", name), make("small", "publik"));
    main.append(head, ...parts);
    const bug = bugButton(); // here before the sign-in too, over the hidden page
    Object.assign(bug.style, { position: "absolute", top: "12px", right: "16px" });
    root.replaceChildren(main, bug);
    if (!host.isConnected) { document.adoptedStyleSheets = [...document.adoptedStyleSheets, cover]; document.body.append(host); }
    root.querySelector("h1")?.focus();
  };
  return {
    /** Resolves with the button pressed, or "changed" when the person signs in or out in another window, or presses Sign in with publik in the popup. */
    show: (s, ...extra) => new Promise((resolve) => {
      const done = (action) => { chrome.storage.onChanged.removeListener(changed); resolve(action); };
      const changed = (changes, area) => { if ((area === "local" && changes[INSTALL]) || (area === "session" && own() && changes[START]?.newValue)) done("changed"); };
      chrome.storage.onChanged.addListener(changed);
      draw(make("h1", s.title, { tabIndex: -1 }), make("p", s.body), ...(s.note ? [make("p", s.note, { className: "note" })] : []), ...extra,
        ...s.buttons.map((b) => make("button", b.label, { type: "button", className: b.quiet ? "quiet" : "", onclick: () => done(b.action) })));
    }),
    /** publik's page in a frame, until it says that it is done, or the person presses Close. The frame can read nothing of the extension. */
    frame: (url) => new Promise((resolve) => {
      const view = make("iframe", null, { src: url, title: "Sign in with publik", allow: "payment *" });
      const done = () => { window.removeEventListener("message", heard); resolve(); };
      const heard = (e) => { if (e.origin === ORIGIN && e.source === view.contentWindow && e.data?.source === "publik" && (e.data.type === "done" || e.data.type === "close")) done(); };
      window.addEventListener("message", heard);
      draw(view, make("button", "Close", { type: "button", className: "quiet", onclick: done }));
    }),
    close() { host.remove(); document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== hide && s !== cover); },
  };
}

/** publik.html, opened by a press of Sign in with publik in a popup: the person does not press a second time. */
async function pressedInPopup() {
  const at = own() ? (await chrome.storage.session.get(START))[START] : null;
  if (at) await chrome.storage.session.remove(START);
  return ago(at) < MINUTE;
}
async function gate(ui) {
  // go: the person pressed Sign in with publik. publik is asked again first, so with no connection the words and Retry show, not an empty frame.
  for (let note = null, go = false; ; ) {
    const waits = (await endKeys().catch(() => false)) ? NOT_ENDED : null;
    const c = await check(true).catch((e) => { if (e.message !== OLD_BROWSER) throw e; return { state: "unreachable", message: OLD_BROWSER }; });
    if (c.state === "signed_in") return c;
    if (c.state === "unreachable") { await ui.show(gateScreen("unreachable", null, waits, c.message)); continue; }
    // A popup closes when the person goes to the mail with the code, and a page inside a web page is no place for a password: a tab.
    const tab = isPopup() || window.top !== window, url = c.wallet.embedUrl ?? c.stored.embedUrl;
    if (!go && !(go = await pressedInPopup())) {
      go = (await ui.show(gateScreen("sign_in", null, note ?? waits, null, tab))) === "sign_in";
      if (go) note = null;
      if (!go || !tab) continue;
    }
    go = false;
    if (tab) { await chrome.storage.session.set({ [START]: Date.now() }); await openPublik(); note = "Waiting for you to sign in in the other tab."; window.close(); }
    else if (url) {
      await chrome.storage.session.set({ [SIGNING_IN]: Date.now() });
      await ui.frame(url); // done or closed: read GET /wallet again
      await pressedInPopup(); // a press in the popup while the frame was open is used up: Close does not open the frame again
    }
    else note = "publik did not send a sign-in link for this browser. Click Sign in with publik to try again.";
  }
}
let watching = false;
/** The person signed out, or publik took the key back: this page starts again, with the gate. */
function watchSignOut() {
  if (!watching) chrome.storage.onChanged.addListener((changes, area) => { if (area === "local" && changes[INSTALL] && !changes[INSTALL].newValue) location.reload(); });
  watching = true;
}
/** The gate of a page of the extension (popup, side panel, options). Resolves once the person is signed in; `choice` is null when USES_AI is false. */
export async function ensureSignedIn() {
  const ui = screens(), c = await gate(ui);
  ui.close();
  watchSignOut();
  startCounting();
  return { key: c.stored.key, handle: c.stored.handle ?? null, choice: USES_AI ? c.stored.choice : null, offline: c.offline };
}
/** For a 402: show topUpUrlFrom402(body).message, then call this on the click of Get a plan. It opens the plans in publik's tab. */
export const offerPlan = () => openPublik("plan");

/** publik.html: the sign-in, then the account. The install opened it, not the person, so it counts no use. */
async function publikPage() {
  const query = new URLSearchParams(location.search), ui = screens();
  if (query.has("self-test")) { const line = await selfTest(); console.log(line); return void ui.show({ title: "publik self-test", body: line, buttons: [] }); }
  const c = await gate(ui);
  let plan = USES_AI && query.get("view") === "plan";
  watchSignOut();
  for (let w = c.wallet ?? { handle: c.stored.handle }; ; ) {
    if (plan) {
      w = (await readWallet(c.stored.key).catch(() => null))?.wallet ?? null;
      if (!w) { await ui.show(gateScreen("unreachable")); continue; }
      const a = await ui.show(gateScreen("choose", w));
      if (a === "get_plan") {
        w = (await readWallet(c.stored.key).catch(() => null))?.wallet ?? null; // no connection: Retry, not an empty frame
        if (!w) { await ui.show(gateScreen("unreachable")); continue; }
        if (w.planUrl ?? w.embedUrl) { await ui.frame(w.planUrl ?? w.embedUrl); w = (await readWallet(c.stored.key).catch(() => null))?.wallet ?? w; }
      }
      if (a !== "changed") { await setChoice(a === "own_key" ? "own_key" : "publik"); plan = false; }
      continue;
    }
    const box = make("input", null, { type: "checkbox", checked: (await get(COUNT_USE)) !== false, onchange: () => void setCountUse(box.checked) }), row = make("label", null);
    row.append(box, "Count app use");
    if ((await ui.show(gateScreen("account", w), row)) === "sign_out") await signOut(); // watchSignOut() loads the page again
  }
}

// ---------- usage counting: /skills/telemetry.md sections 3-5 ----------
/** Off when the person turned it off (setCountUse(false)), or when the browser sends Do Not Track or Global Privacy Control. */
async function usageOff() {
  let dnt = navigator.globalPrivacyControl === true;
  if (typeof document !== "undefined") { // the service worker cannot read Do Not Track: a page keeps it for the worker
    dnt ||= navigator.doNotTrack === "1";
    if (((await get(BROWSER_DNT)) ?? false) !== dnt) await set(BROWSER_DNT, dnt);
  } else dnt ||= (await get(BROWSER_DNT)) === true;
  return dnt || (await get(COUNT_USE)) === false;
}
/** A setting: "Count app use". On unless the person turns it off. publik.html has the switch. */
export const setCountUse = (on) => set(COUNT_USE, on);

/** POST /api/v1/telemetry. */
async function sendEvent(key, install_id, event) {
  const { name: _, ...system } = await computer();
  return fetch(`${ORIGIN}/api/v1/telemetry`, { method: "POST", credentials: "omit", keepalive: true, signal: AbortSignal.timeout(5_000),
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({ v: 1, app: APP_SLUG, install_id, event, app_version: version(), ...system }) });
}

/**
 * One real use by the person: a page of the extension opens (ensureSignedIn calls it), a click on the icon, or your own call
 * when the extension did its job for the person. Call it as often as you like: app_opened is sent when a use starts, then
 * active_session every 30 minutes while the use goes on. A start of the browser is not a use: do not call it there.
 */
export async function countUse() {
  try {
    const stored = await load();
    if (!stored?.claimed || (await usageOff())) return;
    // A popup can close before the event is out, so a page gives the job to the service worker. No answer: it does it here.
    if (typeof document !== "undefined" && (await chrome.runtime.sendMessage({ publik: "use" }).catch(() => null))) return;
    const job = await alone(async () => {
      const u = (await get(USE)) ?? {}, now = Date.now();
      if (ago(u.failedAt) < MINUTE) return null;
      const event = ago(u.usedAt) >= USE_MS ? "app_opened" : ago(u.sentAt) >= USE_MS ? "active_session" : null;
      if (!event && ago(u.usedAt) < MINUTE) return null;
      await set(USE, { usedAt: now, sentAt: event ? now : u.sentAt });
      let id = await get(TELEMETRY_ID);
      if (event && !UUID.test(id ?? "")) await set(TELEMETRY_ID, (id = crypto.randomUUID()));
      return event && { event, id, before: u };
    });
    if (!job) return;
    await sendEvent(stored.key, job.id, job.event)
      .catch(() => alone(() => set(USE, { ...job.before, failedAt: Date.now() }))); // not sent: the next use tries again, after a minute
  } catch { /* counting never fails the extension */ }
}
let counting = false;
/** A page that stays open (a side panel, a tab): the use goes on while the page is visible and the person moves or types in it. */
function startCounting() {
  if (counting) return;
  counting = true;
  let touched = false;
  for (const e of ["pointermove", "pointerdown", "keydown", "wheel"]) addEventListener(e, () => { touched = true; }, { passive: true, capture: true });
  setInterval(() => { if (touched && document.visibilityState === "visible") void countUse(); touched = false; }, 5 * MINUTE);
  void countUse();
}

// ---------- publik API calls: from the service worker or a page of the extension ----------
/** The key this extension uses: the stored choice decides. */
export async function resolveProvider(userKey) {
  const s = await load();
  if (s?.claimed && s.choice === "publik") return { kind: "publik", baseURL: DEFAULT_BASE_URL, apiKey: s.key };
  return userKey?.apiKey ? { kind: "own", ...userKey } : { kind: "needs_own_key" };
}
/** OpenAI-compatible client config: new OpenAI(clientConfig(p)). publik answers an extension on POST /chat/completions. */
export const clientConfig = (p) => ({ baseURL: p.baseURL, apiKey: p.apiKey, dangerouslyAllowBrowser: true });
/** A 402 renders its message and one button, Get a plan (offerPlan). */
export const topUpUrlFrom402 = (body) => ({ message: body?.error?.message ?? "Not enough publik API balance.", url: body?.error?.top_up_url ?? null });

/** Why publik counts no use of this extension, or null. The event has a made-up key: publik answers for the slug, and never keeps it. */
async function notCounted() {
  if (await usageOff()) return "Count app use is off, or this browser asks sites not to track.";
  const r = await sendEvent(`pk_live_${"0".repeat(12)}_${"0".repeat(32)}`, crypto.randomUUID(), "app_opened").catch(() => null);
  if (r?.status === 404) return `publik has no public listing "${APP_SLUG}" (404). Publish the listing, or correct APP_SLUG.`;
  return r?.ok ? null : ((await r?.json().catch(() => null))?.error?.message ?? UNREACHABLE);
}
/** The builder's check: open publik.html?self-test in the loaded extension. It proves the token, publik, and background() in the service worker. */
export async function selfTest() {
  try {
    const heard = await chrome.runtime.sendMessage({ publik: "state" }).catch(() => null);
    if (typeof heard?.signedIn !== "boolean") throw new Error("the service worker does not call background().");
    if (!(await fetch(chrome.runtime.getURL(REPORT_PAGE)).then((r) => r.ok, () => false))) throw new Error(`${REPORT_PAGE} is missing: the bug button opens it.`);
    const p = await provision();
    if (!p.ok) throw new Error(p.message ?? UNREACHABLE);
    const r = await readWallet(p.stored.key).catch(() => { throw new Error(UNREACHABLE); });
    if (!r.wallet) throw new Error(r.message ?? `GET /wallet answered ${r.status}`);
    const why = await notCounted();
    return `publik self-test: ok ${APP_SLUG} ${version()}${why ? `. No use is counted: ${why}` : ""}`;
  } catch (e) { return `publik self-test: failed: ${e instanceof Error ? e.message : String(e)}`; }
}

if (globalThis.document?.documentElement.hasAttribute("data-publik-page")) void publikPage();
