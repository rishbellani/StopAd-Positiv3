(() => {
  const SELECTORS = {
    ads: ["ins.adsbygoogle", "[id^='google_ads_iframe']", "[id^='div-gpt-ad']", "[id^='taboola-']", ".OUTBRAIN",
      "amp-ad", "amp-embed[type='taboola']", "#carbonads", "iframe[src*='doubleclick.net']", "iframe[src*='googlesyndication.com']"],
    cookies: ["#onetrust-consent-sdk", "#CybotCookiebotDialog", "#CybotCookiebotDialogBodyUnderlay", ".fc-consent-root",
      "#didomi-host", ".qc-cmp2-container", "#usercentrics-root", ".osano-cm-window", "#truste-consent-track",
      "#cookie-law-info-bar", ".cc-window.cc-banner", "#iubenda-cs-banner", "[id^='sp_message_container']",
      ".cky-consent-container", ".cky-overlay", "#cmplz-cookiebanner-container", ".klaro .cookie-notice",
      "#axeptio_overlay", "#cookiescript_injected", "#cookie-notice", "#gdpr-cookie-message"],
    distractions: ["#intercom-container", ".intercom-lightweight-app", "#drift-widget-container", "#hubspot-messages-iframe-container",
      "#tidio-chat", ".crisp-client", "#fc_frame", "iframe#launcher", "#onesignal-slidedown-container",
      "[id^='om-'].om-holder", ".privy-popup-container", ".mc-modal", ".mc-modal-bg"],
    social: [".fb-like", ".fb-share-button", ".twitter-share-button", ".addthis_toolbox", ".sharethis-inline-share-buttons",
      ".a2a_kit", ".addtoany_share_save_container"]
  };
  // Ads that sites mix into their own content, so no ad-company domain gives them away.
  const SITE_ADS = [
    [/(^|\.)youtube\.com$/, ["ytd-reel-video-renderer:has(ytd-ad-slot-renderer)", "#shorts-inner-container > *:has(ytd-ad-slot-renderer)",
      "ytd-rich-item-renderer:has(ytd-ad-slot-renderer)", "ytd-ad-slot-renderer", "ytd-in-feed-ad-layout-renderer",
      "ytd-promoted-sparkles-web-renderer", "ytd-companion-slot-renderer", "ytd-search-pyv-renderer", "ytd-promoted-video-renderer", "ytd-display-ad-renderer",
      "ytd-video-masthead-ad-v3-renderer", "ytd-player-legacy-desktop-watch-ads-renderer", "ytd-ads-engagement-panel-content-renderer",
      "ytm-rich-item-renderer:has(ad-slot-renderer)", "ad-slot-renderer", "ytm-companion-ad-renderer", "ytm-promoted-sparkles-web-renderer", "#masthead-ad", "#player-ads", ".ytp-ad-overlay-container",
      "ytd-engagement-panel-section-list-renderer[target-id='engagement-panel-ads']"]],
    [/(^|\.)google\.[a-z.]+$/, ["#tads", "#tadsb", "#bottomads", ".commercial-unit-desktop-top", ".commercial-unit-desktop-rhs"]],
    [/(^|\.)bing\.com$/, [".b_ad", ".b_adTop", ".b_adBottom"]],
    [/(^|\.)amazon\.[a-z.]+$/, [".AdHolder", "[data-component-type='s-search-result']:has(.puis-sponsored-label-text)"]],
    [/(^|\.)reddit\.com$/, ["shreddit-ad-post", "shreddit-comments-page-ad", "shreddit-comment-tree-ad"]]
  ];
  // Feeds where only a visible label marks the ad: [site, one post, labels].
  const LABELLED = [
    [/(^|\.)youtube\.com$/, "ytd-rich-item-renderer, ytd-reel-video-renderer", ["Sponsored"]],
    [/(^|\.)instagram\.com$/, "article", ["Sponsored", "Ad"]],
    [/(^|\.)facebook\.com$/, "div[aria-posinset]", ["Sponsored"]],
    [/(^|\.)(x|twitter)\.com$/, "[data-testid='cellInnerDiv']", ["Ad", "Promoted"]],
    [/(^|\.)linkedin\.com$/, ".feed-shared-update-v2, [data-id^='urn:li:activity']", ["Promoted"]],
    [/(^|\.)tiktok\.com$/, "[data-e2e='recommend-list-item-container']", ["Sponsored"]]
  ];
  const host = cleanHost(location.hostname);
  const style = document.createElement("style");
  const rule = list => list.map(s => `${s}{display:none!important}`).join("\n"), adRule = list => list.map(s => s + HIDE_AD).join("\n");

  async function apply() {
    const s = await chrome.runtime.sendMessage({ do: "rules" }).catch(() => null);
    if (!s) return;
    if (s.off) { style.textContent = ""; countSoon(); return; }
    let css = Object.keys(SELECTORS).filter(k => s.on[k]).map(k => (k === "ads" ? adRule : rule)(SELECTORS[k])).join("\n");
    css += "\n" + rule(s.hidden);
    if (s.on.ads) {
      for (const [site, list] of SITE_ADS) if (site.test(host)) css += "\n" + adRule(list);
      css += "\n[data-sap-ad],[data-sap-text]" + HIDE_AD + "\n" + listRules(s);
      watchLabels();
      watchText(s.site.t);
    }
    style.textContent = css;
    if (!style.isConnected) (document.head || document.documentElement).append(style);
    if (s.on.cookies) freeScroll();
    countSoon();
  }

  // ---- counting: tell the worker how many ads this page had ----
  const youtube = /(^|\.)youtube\.com$/.test(host), FILLED = "img[src], iframe, video, a[href], picture, canvas";
  const adVideos = new Set(), started = new Map(); // YouTube video id -> ads that began anyway
  const videoId = () => new URLSearchParams(location.search).get("v") || location.pathname.match(/^\/shorts\/([\w-]+)/)?.[1] || "";
  // YouTube pages are huge, so look only at its known ad boxes there, never at the whole page.
  const YT = youtube && [...SITE_ADS[0][1], "[data-sap-ad]", "[data-sap-text]"].join(",");
  const YT_FAST = youtube && [...SITE_ADS[0][1].filter(q => !q.includes(":has(")), "[data-sap-ad]", "[data-sap-text]"].join(",");
  function youtubeBoxes() {
    const found = new Set();
    for (let el of style.textContent ? document.querySelectorAll(YT_FAST) : []) {
      if (!el.querySelector(FILLED) && !el.textContent.trim()) continue; // an empty holder
      for (let up; (up = el.parentElement?.closest(YT)); ) el = up;
      if (!el.parentElement || el.parentElement.checkVisibility()) found.add(el); // not on a page YouTube put away
    }
    return found.size;
  }
  function countBoxes() {
    let boxes = 0, left = 30000;
    const walk = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_ELEMENT, el => {
      if (--left < 0) return NodeFilter.FILTER_REJECT;
      const css = getComputedStyle(el);
      if (css.display !== "none") return NodeFilter.FILTER_SKIP;
      if (css.getPropertyValue("--sap-ad")) boxes++;
      return NodeFilter.FILTER_REJECT; // boxes inside a hidden box are the same ad
    });
    walk.nextNode();
    return boxes;
  }
  function countAds() {
    const boxes = youtube ? youtubeBoxes() : countBoxes();
    const id = videoId(), video = style.textContent && id ? Math.max(adVideos.has(id) ? 1 : 0, started.get(id) || 0) : 0;
    chrome.runtime.sendMessage({ do: "found", boxes, video }).catch(() => {});
  }
  let counting = 0, pause = 1000;
  const countSoon = () => {
    counting ||= setTimeout(() => {
      requestIdleCallback(() => { // when the page has nothing better to do
        counting = 0;
        if (!chrome.runtime?.id) return;
        const t = performance.now();
        countAds();
        pause = Math.max(1000, (performance.now() - t) * 50); // never more than about 2% of the time
      }, { timeout: 2000 });
    }, pause);
  };
  new MutationObserver(countSoon).observe(document, { childList: true, subtree: true });
  addEventListener("pageshow", e => { if (e.persisted) countSoon(); });
  document.addEventListener("sap-video-ad", e => {
    const [what, id] = String(e.detail).split(":");
    if (what === "removed") adVideos.add(id);
    else started.set(videoId(), (started.get(videoId()) || 0) + 1);
    countSoon();
  });

  function listRules({ site, listCss }) {
    const keep = new Set(site.s), lines = new Set(site.s.map(q => adRule([q])));
    return adRule(site.h.filter(q => !keep.has(q))) + "\n" + (lines.size ? listCss.split("\n").filter(l => !lines.has(l)).join("\n") : listCss);
  }

  let watching = false;
  function watchLabels() {
    const mine = LABELLED.filter(([site]) => site.test(host));
    if (watching || !mine.length) return;
    watching = true;
    // Look only at the posts that changed: these feeds grow without end.
    const changed = new Set(), posts = mine.map(([, post]) => post).join(",");
    let timer = 0;
    const scan = () => {
      timer = 0;
      for (const el of changed) {
        const labels = mine.filter(([, post]) => el.matches(post)).flatMap(m => m[2]), walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let n, ad = false;
        while (!ad && (n = walk.nextNode())) ad = labels.includes(n.data.trim());
        if (ad !== el.hasAttribute("data-sap-ad")) el.toggleAttribute("data-sap-ad", ad);
      }
      changed.clear();
    };
    const around = node => { for (let el = node.nodeType === 1 ? node : node.parentElement; (el = el?.closest(posts)); el = el.parentElement) changed.add(el); };
    new MutationObserver(list => {
      for (const r of list) {
        around(r.target);
        for (const n of r.addedNodes) if (n.nodeType === 1) { if (n.matches(posts)) changed.add(n); n.querySelectorAll(posts).forEach(el => changed.add(el)); }
      }
      if (changed.size) timer ||= setTimeout(scan, 100);
    }).observe(document, { childList: true, subtree: true, characterData: true });
    document.querySelectorAll(posts).forEach(el => changed.add(el));
    scan();
  }

  // List rules of the kind "this box, when it says Sponsored".
  let textRules = [], textTimer = 0;
  function watchText(rules = []) {
    const first = !textRules.length;
    textRules = rules.flatMap(([css, text]) => {
      try { document.createElement("i").matches(css); const m = text.match(/^\/(.+)\/([a-z]*)$/); return [[css, m ? new RegExp(m[1], m[2].replace(/[gy]/g, "")) : text]]; }
      catch { return []; } // a rule this browser does not understand
    });
    const scan = () => {
      textTimer = 0;
      for (const [css, text] of textRules) for (const el of document.querySelectorAll(`:is(${css}):not([data-sap-text])`)) {
        const says = el.textContent.slice(0, 20000);
        if (typeof text === "string" ? says.includes(text) : text.test(says)) el.setAttribute("data-sap-text", "");
      }
    };
    if (!textRules.length) return;
    scan();
    if (first) new MutationObserver(() => { textTimer ||= setTimeout(scan, 300); }).observe(document, { childList: true, subtree: true });
  }

  // Consent tools often lock scrolling. Undo it only when one we hide is present.
  function freeScroll() {
    const query = SELECTORS.cookies.join(",");
    const check = () => {
      if (!document.body || !style.textContent || !document.querySelector(query)) return;
      for (const el of [document.documentElement, document.body])
        if (getComputedStyle(el).overflowY === "hidden") el.style.setProperty("overflow", "auto", "important");
    };
    [500, 1500, 3000, 6000].forEach(t => setTimeout(check, t));
  }

  function selectorFor(el) {
    const unique = q => document.querySelectorAll(q).length === 1;
    const parts = [];
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      if (n.id && unique("#" + CSS.escape(n.id))) { parts.unshift("#" + CSS.escape(n.id)); return parts.join(" > "); }
      const same = [...n.parentElement.children].filter(c => c.localName === n.localName);
      parts.unshift(CSS.escape(n.localName) + (same.length > 1 ? `:nth-of-type(${same.indexOf(n) + 1})` : ""));
    }
    return "body > " + parts.join(" > ");
  }

  let stopPicking = null;
  function pick() {
    if (stopPicking) return;
    const box = document.createElement("div"), tip = document.createElement("div");
    box.style.cssText = "all:initial;position:fixed;z-index:2147483647;pointer-events:none;border:3px solid #000;outline:2px solid #fff;background:#0003;border-radius:4px";
    tip.style.cssText = "all:initial;position:fixed;z-index:2147483647;pointer-events:none;left:50%;bottom:24px;transform:translateX(-50%);background:#000;border:2px solid #fff;color:#fff;font:600 15px system-ui;padding:12px 18px;border-radius:10px";
    tip.textContent = "Click anything to hide it. Press Esc to cancel.";
    document.documentElement.append(box, tip);
    // Clicks inside an embedded frame never reach this page, so let them land on the frame's box.
    const frames = document.createElement("style");
    frames.textContent = "iframe{pointer-events:none!important}";
    document.documentElement.append(frames);
    let target = null;
    const move = e => {
      target = e.target;
      const r = target.getBoundingClientRect();
      Object.assign(box.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
    };
    const swallow = e => { e.preventDefault(); e.stopImmediatePropagation(); };
    const click = async e => {
      swallow(e);
      const el = e.target;
      stopPicking();
      if (el === document.body || el === document.documentElement) return;
      await chrome.runtime.sendMessage({ do: "hide", selector: selectorFor(el) }).catch(() => {});
    };
    const key = e => { if (e.key === "Escape") { swallow(e); stopPicking(); } };
    const on = [["mousemove", move], ["mousedown", swallow], ["mouseup", swallow], ["click", click], ["keydown", key]];
    on.forEach(([t, f]) => addEventListener(t, f, true));
    stopPicking = () => { on.forEach(([t, f]) => removeEventListener(t, f, true)); box.remove(); tip.remove(); frames.remove(); stopPicking = null; };
  }

  chrome.runtime.onMessage.addListener((m, _, reply) => { if (m === "pick") { pick(); reply(true); } if (m === "refresh") apply(); });
  apply();
})();
