# Stop Ad Positive

![Stop Ad Positive: a red smiling logo among grey ad boxes](https://raw.githubusercontent.com/rishbellani/StopAd-Positiv3/main/thumbnail.png)

**Stop Ad Positive** instead of ~~Adblock Plus~~: a free, open-source alternative to Adblock Plus.

An original ad blocker for Chrome, Edge and Brave (Manifest V3, version 121 or later). Every feature is free. People sign in with a publik account to open the popup and settings.

- `extension/`: the extension. Load it from `chrome://extensions` with Developer mode on, then Load unpacked.
- `index.html` and `logo.svg`: the download page, hosted by GitHub Pages. `site/stop-ad-positive.zip` is the download.
- `extension/lists.js` reads filter lists; `extension/player.js` handles ads inside YouTube videos.
- `make_rules.py`: the built-in domain lists. Edit it, then run `sh build.sh`.
- `tests/`: browser tests. Set `CHROME_PATH` to test another Chrome version. Run `node tests/test.js` and `node tests/youtube.js` (needs Playwright).

This is an independent project. It is not made by or connected to Adblock Plus.

## License
MIT. EasyList and EasyPrivacy are not part of this project; the extension downloads them from easylist.to.

Current status and next steps: [HANDOFF.md](HANDOFF.md).
