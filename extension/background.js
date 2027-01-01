import "./shared.js";
import "./lists.js";
import { background } from "./publik.ext.js";
import { startCounter, counts, report, forgetKinds, toRegex } from "./counter.js";
import { checkVersion } from "./update.js";

background(); // Sign in with publik
startCounter();
const RULESETS = ["ads", "trackers", "social", "distractions"];
const STARTER_LISTS = [
  { url: "https://easylist.to/easylist/easylist.txt", group: "ads" },
  { url: "https://easylist.to/easylist/easyprivacy.txt", group: "trackers" }
];
const DAY = 864e5, store = chrome.storage.local, dnr = chrome.declarativeNetRequest;
// Rule ids below 10 are the person's own settings; the rest come from lists.
// Priorities: built-in 1, list block 2, list exception 3, added by hand 5, paused site 100.

async function applySettings() {
  const s = await store.get(DEFAULTS);
  const rules = [];
  if (s.paused.length) rules.push({ id: 1, priority: 100, action: { type: "allowAllRequests" },
    condition: { requestDomains: s.paused, resourceTypes: ["main_frame"] } });
  if (s.blocked.length) rules.push({ id: 2, priority: 5, action: { type: "block" },
    condition: { requestDomains: s.blocked, domainType: "thirdParty" } });
  await dnr.updateDynamicRules({ removeRuleIds: [1, 2, 3], addRules: rules });
  await dnr.updateEnabledRulesets({ enableRulesetIds: RULESETS.filter(r => s.on[r]), disableRulesetIds: RULESETS.filter(r => !s.on[r]) });

  // The YouTube player script runs inside the page, so it is added or removed as a whole.
  // Change it in one step: a YouTube tab that opens while it is missing would show its ads.
  const have = (await chrome.scripting.getRegisteredContentScripts({ ids: ["player"] })).length;
  if (s.on.ads && !s.paused.includes("youtube.com")) {
    const off = s.paused.filter(p => p.endsWith(".youtube.com")).map(p => `*://${p}/*`);
    const script = { id: "player", js: ["player.js"], world: "MAIN", runAt: "document_start", allFrames: true,
      matches: ["*://*.youtube.com/*", "*://*.youtube-nocookie.com/*"], excludeMatches: off };
    await chrome.scripting[have ? "updateContentScripts" : "registerContentScripts"]([script]);
  } else if (have) await chrome.scripting.unregisterContentScripts({ ids: ["player"] });
}

// Merges every downloaded list into network rules and per-site hiding rules.
async function applyLists() {
  const { on, listInfo } = await store.get({ on: DEFAULTS.on, listInfo: [] });
  const data = await store.get(listInfo.map(l => "list:" + l.url));
  const adLists = listInfo.filter(l => l.group === "ads" && on.ads).map(l => data["list:" + l.url]).filter(p => p?.net);
  const adHosts = new Set(adLists.flatMap(p => p.domains)), adPatterns = [];
  for (const { allow, cond } of adLists.flatMap(p => p.net)) {
    if (allow) continue;
    if (cond.requestDomains) cond.requestDomains.forEach(d => adHosts.add(d)); else adPatterns.push(cond.urlFilter);
  }
  const active = listInfo.filter(l => on[l.group] && data["list:" + l.url]?.net).map(l => data["list:" + l.url]);
  const block = [], allow = [], sites = {}, css = new Set(), popups = new Set(), popupPatterns = new Set(), domains = new Set();
  for (let i = 0; i < 256; i++) sites["site:" + i] = {};
  const entry = d => { const b = sites[bucket(d)]; return Object.hasOwn(b, d) ? b[d] : (b[d] = { h: [], s: [] }); };
  for (const p of active) {
    p.domains.forEach(d => domains.add(d));
    p.popups.forEach(d => popups.add(d));
    p.popupPatterns?.forEach(q => popupPatterns.add(q));
    p.generic.forEach(q => css.add(q));
    p.net.forEach(n => (n.allow ? allow : block).push(n.cond));
    for (const [d, v] of Object.entries(p.site)) { const e = entry(d); e.h.push(...v.h); e.s.push(...v.s); if (v.t) (e.t ||= []).push(...v.t); }
    p.noGeneric.forEach(d => { entry(d).g = 1; });
  }
  await store.set({ ...sites, popups: [...popups], popupPatterns: [...popupPatterns], listCss: [...css].map(q => q + HIDE_AD).join("\n"), adHosts: [...adHosts], adPatterns });
  forgetKinds();

  let rules = [];
  if (domains.size) rules.push({ priority: 2, action: { type: "block" }, condition: { requestDomains: [...domains], domainType: "thirdParty" } });
  rules.push(...allow.map(condition => ({ priority: 3, action: { type: "allow" }, condition })),
    ...block.map(condition => ({ priority: 2, action: { type: "block" }, condition })));
  rules = rules.slice(0, dnr.MAX_NUMBER_OF_DYNAMIC_RULES - 10).map((r, i) => ({ id: i + 10, ...r }));
  const removeRuleIds = (await dnr.getDynamicRules()).map(r => r.id).filter(id => id >= 10);
  for (let tries = 0; ; tries++) {
    try { await dnr.updateDynamicRules({ removeRuleIds, addRules: rules }); break; }
    catch (e) { // Chrome refuses the whole batch for one bad rule: drop that one and retry.
      const id = +(e.message.match(/id (\d+)/)?.[1] || 0);
      if (!id || tries > 100) throw e;
      rules = rules.filter(r => r.id !== id);
    }
  }
}

async function download(item) {
  try {
    const r = await fetch(item.url, { cache: "no-cache" });
    if (!r.ok) throw new Error(`the server answered ${r.status}`);
    const p = parseList(await r.text()), selectors = p.generic.length + Object.values(p.site).reduce((n, v) => n + v.h.length, 0);
    if (!p.domains.length && !p.net.length && !selectors) throw new Error("no usable rules were found in it");
    await store.set({ ["list:" + item.url]: p });
    return { ...item, domains: p.domains.length, rules: p.net.length, selectors, at: Date.now(), error: "" };
  } catch (e) { return { ...item, error: e.message }; }
}

/** Downloads the lists that are a day old. Setting them up is heavy work, so it happens at most once. always: also when nothing was downloaded. */
async function refresh(always = false) {
  const { listInfo, listFormat } = await store.get({ listInfo: [], listFormat: 1 });
  let list = listInfo.map(l => ({ group: "ads", ...l }));
  if (listFormat < 2) { // first run, or coming from version 1.0
    list = [...STARTER_LISTS.map(l => ({ ...l, at: 0 })), ...list.filter(l => !STARTER_LISTS.some(s => s.url === l.url)).map(l => ({ ...l, at: 0 }))];
    await store.remove(["listDomains", "listExempt"]);
  }
  if (listFormat < 3) { // version 1.2.3 reads more kinds of rules, so read the lists again
    list = list.map(l => ({ ...l, at: 0 }));
    await store.set({ listInfo: list, listFormat: 3 });
  }
  const done = await Promise.all(list.map(l => Date.now() - (l.at || 0) > DAY ? download(l) : l));
  if (done.some((l, i) => l !== list[i])) await store.set({ listInfo: done });
  if (always || done.some((l, i) => l.at !== list[i].at)) await applyLists();
}

// Web pages' scripts cannot read our storage, so the content script asks for what its page needs.
async function pageRules(host) {
  const s = await store.get({ on: DEFAULTS.on, paused: [], hidden: {} }), name = cleanHost(host);
  if (covers(s.paused, name)) return { off: true };
  const names = parents(host), site = { h: [], s: [], t: [], g: false };
  if (!s.on.ads) return { on: s.on, hidden: s.hidden[name] || [], site, listCss: "" };
  const got = await store.get([...new Set(names.map(bucket))]);
  for (const d of names) {
    const b = got[bucket(d)];
    if (!b || !Object.hasOwn(b, d)) continue;
    site.h.push(...b[d].h); site.s.push(...b[d].s); site.t.push(...(b[d].t || [])); site.g ||= !!b[d].g;
  }
  const { listCss } = site.g ? { listCss: "" } : await store.get({ listCss: "" });
  return { on: s.on, hidden: s.hidden[name] || [], site, listCss };
}
async function hide(host, selector) {
  const { hidden } = await store.get({ hidden: {} }), name = cleanHost(host);
  hidden[name] = [...new Set([...(hidden[name] || []), selector])];
  await store.set({ hidden });
}
async function tellTabs() {
  for (const t of await chrome.tabs.query({ url: ["http://*/*", "https://*/*"] })) chrome.tabs.sendMessage(t.id, "refresh").catch(() => {});
}

const messages = {
  counts() {}, // answered below, without waiting for list updates
  async add(url) {
    const { listInfo } = await store.get({ listInfo: [] });
    const starter = STARTER_LISTS.find(l => l.url === url);
    const item = await download({ url, group: starter?.group || "ads" });
    if (item.error) return item.error;
    await store.set({ listInfo: [...listInfo.filter(l => l.url !== url), item] });
    await applyLists();
  },
  async remove(url) {
    const { listInfo } = await store.get({ listInfo: [] });
    await store.remove("list:" + url);
    await store.set({ listInfo: listInfo.filter(l => l.url !== url) });
    await applyLists();
  }
};

// One job at a time, so quick changes cannot overwrite each other.
let queue = Promise.resolve();
const run = job => { const p = queue.then(job); queue = p.catch(e => console.error("Update failed", e)); return p; };

chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !sender.url) return;
  if (m?.do === "rules" || m?.do === "hide") { // from a web page: it can only ask about its own site
    const host = new URL(sender.url).hostname.toLowerCase();
    (m.do === "rules" ? pageRules(host) : run(() => hide(host, String(m.selector)))).then(reply, () => reply(null));
    return true;
  }
  if (m?.do === "found") { if (sender.tab && sender.frameId === 0) report(sender.tab.id, m).catch(() => {}); return; }
  if (!Object.hasOwn(messages, m?.do ?? "") || !sender.url.startsWith(chrome.runtime.getURL(""))) return;
  if (m.do === "counts") { counts(m.tabId).then(reply, () => reply(null)); return true; }
  run(() => messages[m.do](m.url)).then(error => reply({ error }), e => reply({ error: e.message }));
  return true;
});
chrome.runtime.onInstalled.addListener(() => {
  dnr.setExtensionActionOptions({ displayActionCountAsBadgeText: false });
  chrome.action.setBadgeBackgroundColor({ color: "#000000" });
  chrome.action.setBadgeTextColor({ color: "#FFFFFF" });
  chrome.alarms.create("lists", { periodInMinutes: 60 });
  run(applySettings); run(() => refresh(true)); // an update can change how lists are stored
  checkVersion();
});
// Chrome keeps the rules while it is closed, so let the first pages load before looking for newer lists.
chrome.runtime.onStartup.addListener(() => { chrome.alarms.create("lists", { delayInMinutes: 3, periodInMinutes: 60 }); run(applySettings); });
chrome.alarms.onAlarm.addListener(() => { run(() => refresh()); checkVersion(); });
chrome.storage.onChanged.addListener((c, area) => {
  if (area !== "local") return;
  if (c.on || c.paused || c.hidden || c.listCss) tellTabs();
  if (c.blocked) forgetKinds();
  if (c.on || c.paused || c.blocked) run(applySettings);
  if (c.on && (c.on.oldValue?.ads !== c.on.newValue?.ads || c.on.oldValue?.trackers !== c.on.newValue?.trackers)) run(applyLists);
});

// Close tabs that a page opens to a known pop-up ad address. Some open empty first and go to the ad a moment later.
const opened = new Map(); // new tab -> the tab it came from
async function checkPopup(tabId, url) {
  const from = opened.get(tabId);
  if (from === undefined || !/^https?:/.test(url)) return;
  const { on, paused, popups, popupPatterns } = await store.get({ on: DEFAULTS.on, paused: [], popups: [], popupPatterns: [] });
  if (!on.ads) return;
  const source = await chrome.tabs.get(from).catch(() => null), host = source?.url && /^https?:/.test(source.url) ? cleanHost(new URL(source.url).hostname) : "";
  if (host && covers(paused, host)) return;
  const to = cleanHost(new URL(url).hostname);
  if (covers(popups, to) || (to !== host && popupPatterns.some(p => new RegExp(toRegex(p), "i").test(url)))) chrome.tabs.remove(tabId).catch(() => {});
}
chrome.webNavigation.onCreatedNavigationTarget.addListener(({ sourceTabId, tabId, url }) => {
  opened.set(tabId, sourceTabId);
  setTimeout(() => opened.delete(tabId), 5000);
  checkPopup(tabId, url);
});
chrome.webNavigation.onBeforeNavigate.addListener(d => { if (d.frameId === 0) checkPopup(d.tabId, d.url); });
