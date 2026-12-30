import { bugButton, ensureSignedIn, openPublik } from "./publik.ext.js";

document.querySelector("header").append(bugButton());
await ensureSignedIn(); // everything below waits until the person is signed in
document.getElementById("account").onclick = () => openPublik();

(async () => {
  const $ = id => document.getElementById(id), store = chrome.storage.local;
  drawToggles($("toggles"));
  const s = await store.get({ paused: [], blocked: [] });
  $("paused").value = s.paused.join("\n");
  $("blocked").value = s.blocked.join("\n");
  $("save").onclick = async () => {
    const bad = [], read = id => [...new Set($(id).value.split("\n").filter(l => l.trim()).map(l => toDomain(l) || (bad.push(l.trim()), null)).filter(Boolean))];
    const paused = read("paused"), blocked = read("blocked");
    await store.set({ paused, blocked });
    $("saved").textContent = bad.length ? `Saved, except these, which aren't web addresses: ${bad.join(", ")}` : "Saved";
  };

  async function draw() {
    const { listInfo } = await store.get({ listInfo: [] });
    $("lists").replaceChildren(...listInfo.map(l => {
      const row = document.createElement("div"), text = document.createElement("span"), b = document.createElement("button");
      const total = (l.domains || 0) + (l.rules || 0) + (l.selectors || 0);
      row.className = "list"; b.textContent = "Remove";
      text.textContent = l.url + (l.at ? ` (${total.toLocaleString()} rules, updated ${new Date(l.at).toLocaleDateString()})` : l.error ? " (couldn't download, will try again within the hour)" : " (downloading)");
      b.onclick = async () => { b.disabled = true; await chrome.runtime.sendMessage({ do: "remove", url: l.url }); };
      row.append(text, b); return row;
    }));
    $("easy").hidden = listInfo.some(l => l.url === EASYLIST);
  }
  const EASYLIST = "https://easylist.to/easylist/easylist.txt";
  async function add(url) {
    $("add").disabled = $("easy").disabled = true;
    $("listmsg").textContent = "Downloading…";
    const { error } = await chrome.runtime.sendMessage({ do: "add", url });
    $("listmsg").textContent = error ? `Couldn't add that list: ${error}` : "List added";
    $("add").disabled = $("easy").disabled = false;
  }
  $("add").onclick = () => { if ($("url").value && $("url").checkValidity()) add($("url").value); else $("listmsg").textContent = "Enter the full address, starting with https://"; };
  $("easy").onclick = () => add(EASYLIST);
  chrome.storage.onChanged.addListener(c => { if (c.listInfo) draw(); });
  draw();
})();
