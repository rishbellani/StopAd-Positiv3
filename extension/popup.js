import { bugButton, ensureSignedIn, openPublik } from "./publik.ext.js";
import { SITE, newVersion } from "./update.js";

document.querySelector("header").append(bugButton());
await ensureSignedIn(); // everything below waits until the person is signed in
document.getElementById("account").onclick = () => openPublik();

(async () => {
  const $ = id => document.getElementById(id);
  drawToggles($("toggles"));
  const version = await newVersion();
  if (version) {
    $("update").hidden = false;
    $("update").querySelector("b").textContent = `Version ${version} is ready`;
    $("update").querySelector("button").onclick = () => chrome.tabs.create({ url: SITE + "#update" });
  }
  $("settings").onclick = () => chrome.runtime.openOptionsPage();
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!/^https?:/.test(tab?.url || "")) {
    $("host").textContent = "Nothing to block on this page";
    $("pause").hidden = $("pick").disabled = true;
    return;
  }
  const host = cleanHost(new URL(tab.url).hostname);
  const s = await chrome.storage.local.get({ paused: [], hidden: {} });
  const off = covers(s.paused, host);
  $("host").textContent = off ? `Paused on ${host}` : `Working on ${host}`;
  const say = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const showCount = async () => {
    const n = await chrome.runtime.sendMessage({ do: "counts", tabId: tab.id }).catch(() => null);
    $("count").textContent = !n || off ? "" : n.ads || n.trackers ? `About ${say(n.ads, "ad")} and ${say(n.trackers, "tracker")} blocked on this page` : "Nothing blocked on this page yet";
  };
  await showCount();
  setInterval(showCount, 1000);
  $("pause").textContent = off ? "Turn back on for this site" : "Pause on this site";
  $("pause").onclick = async () => {
    const paused = off ? s.paused.filter(p => !covers([p], host)) : [...s.paused, host];
    await chrome.storage.local.set({ paused });
    setTimeout(() => { chrome.tabs.reload(tab.id); window.close(); }, 200); // let the rules update first
  };
  $("pick").disabled = off;
  $("pick").onclick = async () => {
    try { await chrome.tabs.sendMessage(tab.id, "pick"); window.close(); }
    catch { $("pick").textContent = "Reload the page, then try again"; }
  };
  const n = (s.hidden[host] || []).length;
  if (n) {
    $("unhide").hidden = false;
    $("unhide").textContent = `Show ${n} hidden ${n === 1 ? "item" : "items"} again`;
    $("unhide").onclick = async () => { delete s.hidden[host]; await chrome.storage.local.set({ hidden: s.hidden }); $("unhide").hidden = true; };
  }
})();
