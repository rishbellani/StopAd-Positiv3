# Stop Ad Positive
An original ad blocker for Chrome, Edge and Brave (Manifest V3). Every feature is free.

- `extension/`: the extension. Load it from `chrome://extensions` with Developer mode on, then Load unpacked.
- `site/`: the download page and `stop-ad-positive.zip`. Upload this folder to any static host.
- `extension/lists.js` reads filter lists; `extension/player.js` handles ads inside YouTube videos.
- `make_rules.py`: the built-in domain lists. Edit it, then run `sh build.sh`.
- `tests/`: browser tests. Run `node tests/test.js` and `node tests/youtube.js` (needs Playwright).

## License
MIT. EasyList and EasyPrivacy are not part of this project; the extension downloads them from easylist.to.
