// report.js: never ensureSignedIn() here, because a person who cannot sign in must be able to report that
import { publikKey } from "./publik.ext.js";
const DRAFT = "report.draft", { name, version } = chrome.runtime.getManifest();
const draft = (await chrome.storage.local.get(DRAFT))[DRAFT] ?? {};
// The text stays when the tab closes, until it is sent.
globalThis.publikReportBridge = { info: { draft }, keep: (d) => chrome.storage.local.set({ [DRAFT]: d }), onOpen() {} };
PublikReport.mount({ target: null, app: name, version, key: publikKey });
PublikReport.openReport();
new MutationObserver(() => { if (!document.querySelector("publik-report")) window.close(); }).observe(document.documentElement, { childList: true, subtree: true });
