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
      "ytd-promoted-sparkles-web-renderer", "ytd-companion-slot-renderer", "#masthead-ad", "#player-ads", ".ytp-ad-overlay-container",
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
  const rule = list => list.map(s => `${s}{display:none!important}`).join("\n");

  async function apply() {
    const s = await chrome.storage.local.get({ on: DEFAULTS.on, paused: [], hidden: {} });
    if (covers(s.paused, host)) { style.textContent = ""; return; }
    let css = Object.keys(SELECTORS).filter(k => s.on[k]).map(k => rule(SELECTORS[k])).join("\n");
    css += "\n" + rule(s.hidden[host] || []);
    if (s.on.ads) {
      for (const [site, list] of SITE_ADS) if (site.test(host)) css += "\n" + rule(list);
      css += "\n[data-sap-ad]{display:none!important}\n" + await listRules();
      watchLabels();
    }
    style.textContent = css;
    if (!style.isConnected) (document.head || document.documentElement).append(style);
    if (s.on.cookies) freeScroll();
  }

  async function listRules() {
    const names = parents(location.hostname.toLowerCase());
    const got = await chrome.storage.local.get([...new Set(names.map(bucket))]);
    const mine = names.map(d => got[bucket(d)]).flatMap((b, i) => b && Object.hasOwn(b, names[i]) ? [b[names[i]]] : []);
    const keep = new Set(mine.flatMap(m => m.s));
    let css = rule(mine.flatMap(m => m.h).filter(q => !keep.has(q)));
    if (mine.some(m => m.g)) return css;
    const { listCss = "" } = await chrome.storage.local.get("listCss");
    const lines = new Set([...keep].map(q => rule([q])));
    return css + "\n" + (lines.size ? listCss.split("\n").filter(l => !lines.has(l)).join("\n") : listCss);
  }

  let watching = false;
  function watchLabels() {
    const mine = LABELLED.filter(([site]) => site.test(host));
    if (watching || !mine.length) return;
    watching = true;
    let timer = 0;
    const scan = () => {
      timer = 0;
      for (const [, post, labels] of mine) for (const el of document.querySelectorAll(post)) {
        const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let n, ad = false;
        while (!ad && (n = walk.nextNode())) ad = labels.includes(n.data.trim());
        if (ad !== el.hasAttribute("data-sap-ad")) el.toggleAttribute("data-sap-ad", ad);
      }
    };
    new MutationObserver(() => { timer ||= setTimeout(scan, 200); }).observe(document, { childList: true, subtree: true, characterData: true });
    scan();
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
      const { hidden } = await chrome.storage.local.get({ hidden: {} });
      hidden[host] = [...new Set([...(hidden[host] || []), selectorFor(el)])];
      await chrome.storage.local.set({ hidden });
    };
    const key = e => { if (e.key === "Escape") { swallow(e); stopPicking(); } };
    const on = [["mousemove", move], ["mousedown", swallow], ["mouseup", swallow], ["click", click], ["keydown", key]];
    on.forEach(([t, f]) => addEventListener(t, f, true));
    stopPicking = () => { on.forEach(([t, f]) => removeEventListener(t, f, true)); box.remove(); tip.remove(); frames.remove(); stopPicking = null; };
  }

  chrome.runtime.onMessage.addListener((m, _, reply) => { if (m === "pick") { pick(); reply(true); } });
  chrome.storage.onChanged.addListener(c => { if (c.on || c.paused || c.hidden || c.listCss) apply(); });
  apply();
})();
