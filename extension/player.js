// Runs inside YouTube pages. First it takes the ad schedule out of the data the player
// reads. If an ad starts anyway, it is muted and jumped to its end at once.
(() => {
  const AD_KEYS = ["adPlacements", "adSlots", "playerAds", "adBreakHeartbeatParams"];
  const tell = detail => document.dispatchEvent(new CustomEvent("sap-video-ad", { detail })); // for the counter
  const lengths = new Map(); // video id -> its length in seconds
  function clean(o) {
    if (!o || typeof o !== "object") return o;
    if (Array.isArray(o)) { o.forEach(x => { if (x?.playerResponse) clean(x); }); return o; }
    const id = o.videoDetails?.videoId;
    if (id) {
      if (lengths.size > 200) lengths.clear();
      lengths.set(id, +o.videoDetails.lengthSeconds || 0);
      if (AD_KEYS.some(k => o[k]?.length)) tell("removed:" + id);
    }
    for (const k of AD_KEYS) if (k in o) delete o[k];
    if (o.playerResponse) clean(o.playerResponse);
    if (Array.isArray(o.entries)) o.entries = o.entries.filter(e => !e?.command?.reelWatchEndpoint?.adClientParams?.isAd);
    return o;
  }
  const parse = JSON.parse;
  JSON.parse = function (...a) { return clean(parse.apply(this, a)); };
  const json = Response.prototype.json;
  Response.prototype.json = function () { return json.call(this).then(clean); };
  let first;
  Object.defineProperty(window, "ytInitialPlayerResponse", { configurable: true, get: () => first, set: v => { first = clean(v); } });

  const length = () => lengths.get(new URLSearchParams(location.search).get("v") || location.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]+)/)?.[1]) || 0;
  let muted = null, inAd = false;
  /** now: called the moment something changed. Then only act when it is sure that this is not the person's own video. */
  function skip(now) {
    const player = document.querySelector(".html5-video-player.ad-showing"), video = player?.querySelector("video");
    if (!!video !== inAd) { inAd = !!video; if (inAd) tell("started:"); }
    if (!video) { if (muted) { muted.muted = false; muted = null; } return; }
    if (!video.muted) { video.muted = true; muted = video; }
    const own = length();
    if (Number.isFinite(video.duration) && video.currentTime < video.duration - 0.2 && (own ? Math.abs(video.duration - own) > 1.5 : !now)) video.currentTime = video.duration;
    player.querySelector(".ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern")?.click();
  }
  const watched = new WeakSet(), players = document.getElementsByClassName("html5-video-player"), changes = new MutationObserver(() => skip(true));
  for (const e of ["loadedmetadata", "durationchange", "playing"]) document.addEventListener(e, () => { if (inAd || document.querySelector(".ad-showing")) skip(true); }, true);
  setInterval(() => {
    for (const p of players) if (!watched.has(p)) { watched.add(p); changes.observe(p, { attributes: true, attributeFilter: ["class"] }); }
    skip(false);
  }, 200);
})();
