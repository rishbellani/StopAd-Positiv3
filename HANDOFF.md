# Handoff

Where Stop Ad Positive stands, for the next person or coding agent. Last updated 2026-12-30, version 1.2.2.

The owner is new to coding. Use plain words, give one step at a time, and say exactly what to click.

## What it is
An original ad blocker for Chrome, Edge and Brave (Manifest V3, version 121 or later). Every feature is free.

| Where | What |
|---|---|
| https://rishbellani.github.io/StopAd-Positiv3/ | Download page. GitHub Pages serves `main`, root folder |
| `site/stop-ad-positive.zip` | The download. Keep this path: people have the link |
| https://publikhq.com/stop-ad-positive | publik listing, slug `stop-ad-positive` |

## Status
- 1.2.2 (a better ad counter) is on `main`, on the download page and in the GitHub release `v1.2.2`. publik found it, its scan flagged something, and it is **waiting for publik's review**. The owner tried 1.2.2 and says the number looks right.
- 1.2.1 is in the GitHub release `v1.2.1`, and **live on publik**, which shows it as "publik verified".
- The owner installed 1.2.1 on Chrome 138 and signed in with a real publik account. Both worked.
- Not confirmed by a person: blocking on the real YouTube and social sites. The tests use practice pages.
- publik's scan noted that no GitHub Actions workflow builds the release zip. It went live anyway. The owner said no to adding one for now, so ask first.

## Release a new version
1. Follow "Make a change" below.
2. Build the release zip. The owner publishes the GitHub release with it attached: Claude Code cloud sessions are not allowed to create releases.
3. The owner presses "Check GitHub for a new release now" in publik's Builder Studio (the app, then Listing). publik may hold it for a quick review.

The branch `publik-sign-in` is merged and can be deleted.

To make the release zip (`manifest.json` must be at the top of it):

```sh
cd extension && zip -r ../stop-ad-positive-chrome-VERSION.zip . -x '_metadata/*'
```

## How it works
- `extension/background.js`: turns lists and settings into blocking rules, updates the lists daily, closes pop-up ad tabs, answers the content script.
- `extension/counter.js`: counts the ads and trackers of each page for the number on the icon and the popup. It is an estimate; the top of the file says how. The addresses stay in session memory.
- `extension/lists.js`: reads EasyList and EasyPrivacy, which are downloaded from easylist.to.
- `extension/content.js`: hides ad boxes, cookie banners and labelled sponsored posts; also the "hide something" picker.
- `extension/player.js`: runs inside YouTube pages. Removes the ad schedule, and skips an ad that starts anyway.
- `extension/publik.ext.js`, `publik.html`, `publik-report.js`, `report.html`, `report.js`: publik's own modules. Changes: the slug, `USES_AI = false`, and `LOCK_STORAGE`.
- `make_rules.py`: the small built-in domain lists.
- `thumbnail.png`: the 16:9 app picture, used in the README, link previews and the publik listing.

## Make a change
1. Edit the files in `extension/` and raise `version` in `manifest.json`.
2. Run `node tests/test.js`, `node tests/youtube.js` and `node tests/count.js` (needs Playwright). Set `CHROME_PATH` to test another Chrome.
3. Run `sh build.sh`, then commit and push to `main`. The download page updates in a minute or two.

## Good to know
- Chrome 138 is the last version for macOS 11, and the owner uses it. Do not raise `minimum_chrome_version` above 138.
- Content scripts must not use `chrome.storage.local`. It holds the secret `pk_` key, and only Chrome 140 and later can lock it.
- `extension/publik-app-token.txt` is public by design. Never commit or print a `pk_` or `pbt_` key.
- Blocking works while signed out. Only the popup and settings wait for the sign-in.
- Keep the name, logo and design original. Do not copy another ad blocker's.
- No ad blocker catches everything. Do not promise that it does.
