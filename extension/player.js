// Runs inside YouTube pages. First it takes the ad schedule out of the data the player
// reads. If an ad starts anyway, it is muted and jumped to its end.
(() => {
  const AD_KEYS = ["adPlacements", "adSlots", "playerAds", "adBreakHeartbeatParams"];
  const tell = detail => document.dispatchEvent(new CustomEvent("sap-video-ad", { detail })); // for the counter
  function clean(o) {
    if (!o || typeof o !== "object") return o;
    if (Array.isArray(o)) { o.forEach(x => { if (x?.playerResponse) clean(x); }); return o; }
    if (o.videoDetails?.videoId && AD_KEYS.some(k => o[k]?.length)) tell("removed:" + o.videoDetails.videoId);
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

  let muted = null, inAd = false;
  setInterval(() => {
    const player = document.querySelector(".html5-video-player.ad-showing"), video = player?.querySelector("video");
    if (!!video !== inAd) { inAd = !!video; if (inAd) tell("started:"); }
    if (!video) { if (muted) { muted.muted = false; muted = null; } return; }
    if (!video.muted) { video.muted = true; muted = video; }
    if (Number.isFinite(video.duration) && video.currentTime < video.duration - 0.2) video.currentTime = video.duration;
    player.querySelector(".ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern")?.click();
  }, 200);
})();
