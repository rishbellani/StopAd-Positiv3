# Notes for coding agents

## publik
- Listing: https://publikhq.com/stop-ad-positive. The app calls no AI model (`USES_AI = false`).
- Sign in with publik: `ensureSignedIn()` in `extension/publik.ext.js` runs first in the popup and settings page. `background()` runs in the service worker. The module also counts app use.
- `extension/publik-app-token.txt` is the app token. It is public by design and committed. The `pk_` key that each browser gets is secret: never print, log or commit one.
- Content scripts must never use `chrome.storage.local`: it holds the `pk_` key, and only Chrome 140 and later lock it. They ask the service worker (`{ do: "rules" }`).
- Bug button: `bugButton()` opens `extension/report.html`.
- Self-test: load the extension, then open `chrome-extension://<id>/publik.html?self-test`.
- Docs: https://publikhq.com/llms.txt, https://publikhq.com/sdk/publik.ext.js.md

Read `HANDOFF.md` first. Update it when the status changes.
