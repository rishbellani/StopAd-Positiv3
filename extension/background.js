importScripts("shared.js", "lists.js");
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
  const have = await chrome.scripting.getRegisteredContentScripts({ ids: ["player"] });
  if (have.length) await chrome.scripting.unregisterContentScripts({ ids: ["player"] });
  if (s.on.ads && !s.paused.includes("youtube.com")) {
    const off = s.paused.filter(p => p.endsWith(".youtube.com")).map(p => `*://${p}/*`);
    await chrome.scripting.registerContentScripts([{ id: "player", js: ["player.js"], world: "MAIN", runAt: "document_start", allFrames: true,
      matches: ["*://*.youtube.com/*", "*://*.youtube-nocookie.com/*"], ...(off.length && { excludeMatches: off }) }]);
  }
}

// Merges every downloaded list into network rules and per-site hiding rules.
async function applyLists() {
  const { on, listInfo } = await store.get({ on: DEFAULTS.on, listInfo: [] });
  const data = await store.get(listInfo.map(l => "list:" + l.url));
  const active = listInfo.filter(l => on[l.group] && data["list:" + l.url]?.net).map(l => data["list:" + l.url]);
  const block = [], allow = [], sites = {}, css = new Set(), popups = new Set(), domains = new Set();
  for (let i = 0; i < 256; i++) sites["site:" + i] = {};
  const entry = d => { const b = sites[bucket(d)]; return Object.hasOwn(b, d) ? b[d] : (b[d] = { h: [], s: [] }); };
  for (const p of active) {
    p.domains.forEach(d => domains.add(d));
    p.popups.forEach(d => popups.add(d));
    p.generic.forEach(q => css.add(q));
    p.net.forEach(n => (n.allow ? allow : block).push(n.cond));
    for (const [d, v] of Object.entries(p.site)) { const e = entry(d); e.h.push(...v.h); e.s.push(...v.s); }
    p.noGeneric.forEach(d => { entry(d).g = 1; });
  }
  await store.set({ ...sites, popups: [...popups], listCss: [...css].map(q => `${q}{display:none!important}`).join("\n") });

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

async function refresh() {
  const { listInfo, listFormat } = await store.get({ listInfo: [], listFormat: 1 });
  let list = listInfo.map(l => ({ group: "ads", ...l }));
  if (listFormat < 2) { // first run, or coming from version 1.0
    list = [...STARTER_LISTS.map(l => ({ ...l, at: 0 })), ...list.filter(l => !STARTER_LISTS.some(s => s.url === l.url)).map(l => ({ ...l, at: 0 }))];
    await store.remove(["listDomains", "listExempt"]);
    await store.set({ listInfo: list, listFormat: 2 });
  }
  const done = await Promise.all(list.map(l => Date.now() - (l.at || 0) > DAY ? download(l) : l));
  if (done.every((l, i) => l === list[i])) return;
  await store.set({ listInfo: done });
  if (done.some((l, i) => l.at !== list[i].at)) await applyLists();
}

const messages = {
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

chrome.runtime.onMessage.addListener((m, _, reply) => {
  if (!messages[m?.do]) return;
  run(() => messages[m.do](m.url)).then(error => reply({ error }), e => reply({ error: e.message }));
  return true;
});
chrome.runtime.onInstalled.addListener(() => {
  dnr.setExtensionActionOptions({ displayActionCountAsBadgeText: true });
  chrome.action.setBadgeBackgroundColor({ color: "#000000" });
  chrome.action.setBadgeTextColor({ color: "#FFFFFF" });
  chrome.alarms.create("lists", { periodInMinutes: 60 });
  run(applySettings); run(refresh);
});
chrome.runtime.onStartup.addListener(() => { chrome.alarms.create("lists", { periodInMinutes: 60 }); run(applySettings); run(refresh); });
chrome.alarms.onAlarm.addListener(() => run(refresh));
chrome.storage.onChanged.addListener(c => {
  if (c.on || c.paused || c.blocked) run(applySettings);
  if (c.on && (c.on.oldValue?.ads !== c.on.newValue?.ads || c.on.oldValue?.trackers !== c.on.newValue?.trackers)) run(applyLists);
});

// Close tabs that a page opens to a known pop-up ad address.
chrome.webNavigation.onCreatedNavigationTarget.addListener(async ({ sourceTabId, tabId, url }) => {
  if (!/^https?:/.test(url)) return;
  const { on, paused, popups } = await store.get({ on: DEFAULTS.on, paused: [], popups: [] });
  if (!on.ads || !covers(popups, cleanHost(new URL(url).hostname))) return;
  const from = await chrome.tabs.get(sourceTabId).catch(() => null);
  if (from?.url && covers(paused, cleanHost(new URL(from.url).hostname))) return;
  chrome.tabs.remove(tabId).catch(() => {});
});
