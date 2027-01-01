// Chrome does not update an extension that was added by hand. Once a day this asks the
// download page which version is the newest (nothing about the person is sent), so the popup can say so.
export const SITE = "https://rishbellani.github.io/StopAd-Positiv3/";
const DAY = 864e5, mine = chrome.runtime.getManifest();
const newer = (a, b) => {
  const x = a.split("."), y = b.split(".");
  for (let i = 0; i < 4; i++) if (+(x[i] || 0) !== +(y[i] || 0)) return +(x[i] || 0) > +(y[i] || 0);
  return false;
};
export async function checkVersion() {
  const { newest } = await chrome.storage.local.get({ newest: null });
  if (mine.update_url || (newest && Math.abs(Date.now() - newest.at) < DAY)) return; // update_url: a store updates it
  const r = await fetch(SITE + "version.json", { cache: "no-cache", credentials: "omit", signal: AbortSignal.timeout(10_000) }).catch(() => null);
  const version = r?.ok && (await r.json().catch(() => null))?.version;
  if (/^\d{1,5}(\.\d{1,5}){1,3}$/.test(version)) await chrome.storage.local.set({ newest: { version, at: Date.now() } }); // else try again in an hour
}
/** The newer version, or "" when this one is the newest. */
export async function newVersion() {
  const { newest } = await chrome.storage.local.get({ newest: null });
  return newest && !mine.update_url && newer(newest.version, mine.version) ? newest.version : "";
}
