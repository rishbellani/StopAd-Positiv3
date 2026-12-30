# Handoff

Where Stop Ad Positive stands, for the next person or coding agent. Last updated 2026-12-30, version 1.2.1.

The owner is new to coding. Use plain words, give one step at a time, and say exactly what to click.

## What it is
An original ad blocker for Chrome, Edge and Brave (Manifest V3, version 121 or later). Every feature is free.

| Where | What |
|---|---|
| https://rishbellani.github.io/StopAd-Positiv3/ | Download page. GitHub Pages serves `main`, root folder |
| `site/stop-ad-positive.zip` | The download. Keep this path: people have the link |
| https://publikhq.com/stop-ad-positive | publik listing, slug `stop-ad-positive` |

## Status
- Done: 1.2.1 is on `main` and on the download page. It has Sign in with publik and the bug button.
- **Open: the publik listing is on hold and its page says "Page not found".** The dashboard asked for the sign-in module and the bug button. Both have been on `main` since 1.2.0, but publik had not read the new version when this was written.
- Not confirmed by a person: signing in with a real publik account, and blocking on the real YouTube and social sites. The tests use practice pages.

## Next steps
1. The owner publishes a GitHub release, tag `v1.2.1`, with `stop-ad-positive-chrome-1.2.1.zip` attached. Claude Code cloud sessions are not allowed to create releases.
2. In publik's Builder Studio, open the app and look for "Check GitHub for a new release now". Without it, publik says it checks within about a day.
3. If the app is still held after that, contact publik.
4. The branch `publik-sign-in` is merged and can be deleted.

To make the release zip (`manifest.json` must be at the top of it):

```sh
cd extension && zip -r ../stop-ad-positive-chrome-1.2.1.zip . -x '_metadata/*'
```

## How it works
- `extension/background.js`: turns lists and settings into blocking rules, updates the lists daily, closes pop-up ad tabs, answers the content script.
- `extension/lists.js`: reads EasyList and EasyPrivacy, which are downloaded from easylist.to.
- `extension/content.js`: hides ad boxes, cookie banners and labelled sponsored posts; also the "hide something" picker.
- `extension/player.js`: runs inside YouTube pages. Removes the ad schedule, and skips an ad that starts anyway.
- `extension/publik.ext.js`, `publik.html`, `publik-report.js`, `report.html`, `report.js`: publik's own modules. Changes: the slug, `USES_AI = false`, and `LOCK_STORAGE`.
- `make_rules.py`: the small built-in domain lists.

## Make a change
1. Edit the files in `extension/` and raise `version` in `manifest.json`.
2. Run `node tests/test.js` and `node tests/youtube.js` (needs Playwright). Set `CHROME_PATH` to test another Chrome.
3. Run `sh build.sh`, then commit and push to `main`. The download page updates in a minute or two.

## Good to know
- Chrome 138 is the last version for macOS 11, and the owner uses it. Do not raise `minimum_chrome_version` above 138.
- Content scripts must not use `chrome.storage.local`. It holds the secret `pk_` key, and only Chrome 140 and later can lock it.
- `extension/publik-app-token.txt` is public by design. Never commit or print a `pk_` or `pbt_` key.
- Blocking works while signed out. Only the popup and settings wait for the sign-in.
- Keep the name, logo and design original. Do not copy another ad blocker's.
- No ad blocker catches everything. Do not promise that it does.
