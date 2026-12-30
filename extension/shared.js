// Used by the worker, the content script, the popup and the settings page.
const DEFAULTS = {
  on: { ads: true, trackers: true, cookies: true, distractions: true, social: false },
  paused: [],      // hostnames where everything is off
  blocked: [],     // domains the person added
  hidden: {},      // hostname -> CSS selectors picked by hand
  listInfo: []     // [{url, group, domains, selectors, at, error}]
};
// Marks what it hides, so the page can count the ads.
const HIDE_AD = "{display:none!important;--sap-ad:1}";
const cleanHost = h => h.replace(/^www\./, "").toLowerCase();
const covers = (list, host) => list.some(p => host === p || host.endsWith("." + p));

// Per-site list rules are split over 256 storage keys, so a page only loads the few it needs.
const bucket = domain => { let n = 0; for (const c of domain) n = (n * 31 + c.charCodeAt(0)) % 256; return "site:" + n; };
const parents = host => host.split(".").map((_, i, a) => a.slice(i).join(".")).filter(d => d.includes("."));

function toDomain(text) {
  let t = text.trim().toLowerCase().replace(/^\|\|/, "").replace(/\^$/, "");
  if (!t) return null;
  try { t = new URL(t.includes("://") ? t : "http://" + t).hostname; } catch { return null; }
  return /^([a-z0-9_-]+\.)+[a-z][a-z0-9-]+$/.test(t) ? cleanHost(t) : null;
}

// The worker is a module, so it reaches these through globalThis.
Object.assign(globalThis, { DEFAULTS, HIDE_AD, cleanHost, covers, bucket, parents, toDomain });
