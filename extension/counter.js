// Works out how many ads and trackers a page really had. Chrome's own counter counts
// requests, so one ad could count ten times, and hidden ads did not count at all.
//   ads      = the ad boxes hidden on the page, or the different ad pictures and frames
//              stopped, whichever is larger (they are often the same ads), plus video ads
//   trackers = the different tracking addresses stopped
const session = chrome.storage.session, key = id => "count:" + id;
const VISIBLE = new Set(["image", "sub_frame", "media", "object"]);
const tabs = new Map(), blank = (doc = "", prev = "") => ({ doc, prev, seen: [], anyAd: false, trackers: [], boxes: 0, video: 0 });

const load = id => {
  if (!tabs.has(id)) tabs.set(id, session.get(key(id)).then(s => s[key(id)] || blank()));
  return tabs.get(id);
};
const total = c => ({ ads: Math.max(c.boxes, c.seen.length, c.anyAd ? 1 : 0) + c.video, trackers: c.trackers.length });
/** The count of one page. Its first requests can be blocked before Chrome says that the page changed, so go by the page's id, not by the order. */
function pageOf(id, doc, committed = false) {
  const p = load(id).then(c => !doc || c.doc === doc || (!committed && c.prev === doc) ? c : blank(doc, c.doc));
  tabs.set(id, p);
  return p;
}
export const counts = async id => total(await load(id));

const waiting = new Set();
function show(id) { // many changes come at once, so write and draw at most a few times a second
  if (waiting.has(id)) return;
  waiting.add(id);
  setTimeout(async () => {
    waiting.delete(id);
    const c = await load(id), { ads } = total(c);
    await session.set({ [key(id)]: c });
    chrome.action.setBadgeText({ tabId: id, text: ads > 999 ? "999+" : ads ? String(ads) : "" }).catch(() => {}); // the tab may be closed
  }, 200);
}

// ---- which kind of request was it? ----
let known = null;
const names = async file => new Set((await (await fetch(chrome.runtime.getURL(`rules/${file}.json`))).json()).flatMap(r => r.condition.requestDomains));
const has = (set, host) => parents(host).some(d => set.has(d));
/** A filter-list address pattern as a regular expression. */
export function toRegex(p) {
  const start = p.startsWith("||") ? "^[a-z-]+://([^/?#]*\\.)?" : p.startsWith("|") ? "^" : "";
  const body = p.replace(/^\|\|?/, ""), end = body.endsWith("|") ? "$" : "";
  return start + body.replace(/\|$/, "").replace(/[.+?${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\^/g, "(?:[^\\w.%-]|$)") + end;
}
const kinds = () => known ||= (async () => {
  const [ads, trackers, other, more, s] = await Promise.all([names("ads"), names("trackers"), names("distractions"), names("social"), chrome.storage.local.get({ adHosts: [], adPatterns: [], blocked: [] })]);
  const hosts = new Set([...ads, ...s.adHosts, ...s.blocked]), groups = [];
  for (let i = 0; i < s.adPatterns.length; i += 200) groups.push(new RegExp(s.adPatterns.slice(i, i + 200).map(toRegex).join("|"), "i"));
  return (url, host) => has(trackers, host) ? "tracker" : has(hosts, host) ? "ad" : has(other, host) || has(more, host) ? "other" : groups.some(g => g.test(url)) ? "ad" : "tracker";
})();
export const forgetKinds = () => { known = null; };

async function blocked({ tabId, url, type, frameId, documentId }) {
  const doc = frameId === 0 ? documentId : "", page = pageOf(tabId, doc); // before any waiting
  const u = new URL(url), kind = (await kinds())(url, u.hostname), c = await page;
  if (kind === "other" || (doc && doc === c.prev)) return; // prev: a late request of the page before
  if (kind === "tracker") { if (c.trackers.includes(u.hostname) || c.trackers.length >= 500) return; c.trackers.push(u.hostname); }
  else {
    const where = u.origin + u.pathname, fresh = VISIBLE.has(type) && c.seen.length < 500 && !c.seen.includes(where);
    if (!fresh && c.anyAd) return;
    c.anyAd = true;
    if (fresh) c.seen.push(where);
  }
  show(tabId);
}
// A page's very first requests can come before the page is committed. Chrome then gives a
// made-up frame number, so hold them until the commit says whose they are.
const early = new Map();
function onBlocked(d) {
  if (!d.documentId || d.documentLifecycle) return blocked(d);
  if (!early.has(d.documentId)) {
    early.set(d.documentId, []);
    setTimeout(() => release(d.documentId), 2000); // in case the commit came first
  }
  early.get(d.documentId).push(d);
}
function release(doc, frameId) {
  const held = early.get(doc) || [];
  early.delete(doc);
  for (const d of held) load(d.tabId).then(c => blocked({ ...d, frameId: c.doc === doc ? 0 : frameId ?? d.frameId })).catch(() => {});
}
/** The page reports its hidden ad boxes and the video ads that were taken out. */
export async function report(id, { boxes, video }) {
  const c = await load(id), n = x => Math.min(999, Math.max(0, Math.trunc(Number(x)) || 0));
  if (c.boxes === n(boxes) && c.video === n(video)) return;
  c.boxes = n(boxes); c.video = n(video);
  show(id);
}

/** Call once at the top level of the service worker. */
export function startCounter() {
  chrome.webRequest.onErrorOccurred.addListener(d => {
    if (d.tabId >= 0 && d.error === "net::ERR_BLOCKED_BY_CLIENT" && d.type !== "main_frame") Promise.resolve(onBlocked(d)).catch(() => {});
  }, { urls: ["http://*/*", "https://*/*"] });
  chrome.webNavigation.onCommitted.addListener(d => {
    if (d.frameId === 0 && d.tabId >= 0 && d.documentLifecycle !== "prerender") { pageOf(d.tabId, d.documentId, true); show(d.tabId); }
    release(d.documentId, d.frameId);
  });
  chrome.tabs.onRemoved.addListener(id => { tabs.delete(id); session.remove(key(id)); });
}
