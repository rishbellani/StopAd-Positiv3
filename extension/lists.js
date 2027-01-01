// Turns public filter lists into rules Chrome understands. Rules that Chrome has
// no equivalent for (regular expressions, wildcard sites and so on) are skipped.
const TYPES = { script: "script", image: "image", stylesheet: "stylesheet", xmlhttprequest: "xmlhttprequest", subdocument: "sub_frame",
  media: "media", font: "font", websocket: "websocket", ping: "ping", object: "object", other: "other" };
const PLAIN = /^([a-z0-9_-]+\.)+[a-z][a-z0-9-]+$/;

function parseList(text) {
  const out = { domains: [], net: [], generic: [], site: {}, noGeneric: [], popups: [], popupPatterns: [] };
  const site = d => Object.hasOwn(out.site, d) ? out.site[d] : (out.site[d] = { h: [], s: [] });
  const unhide = new Set();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line[0] === "!" || /^\[Adblock/i.test(line)) continue;
    const c = line.match(/^([^#]*)#([@?]?)#(.+)$/);
    if (c) {
      let css = c[3].replaceAll(":-abp-has(", ":has("), text = "";
      const t = c[2] !== "@" && css.match(/^(.+?):(?:has-text|-abp-contains)\((.+)\)$/); // "this box, when it says Sponsored"
      if (t && !t[1].includes(",") && !/:(has-text|-abp-contains)\(/.test(t[2]) && t[1].split("(").length === t[1].split(")").length) [, css, text] = t;
      if (/[{}]|-abp-|:(xpath|matches|contains|has-text|upward|remove|style)\b|^\+js/.test(css)) continue;
      const names = c[1].split(",").filter(Boolean), yes = names.filter(d => PLAIN.test(d)), no = names.filter(d => d[0] === "~").map(d => d.slice(1));
      if (c[2] === "@") { if (!names.length) unhide.add(css); yes.forEach(d => site(d).s.push(css)); }
      else if (text) yes.forEach(d => (site(d).t ||= []).push([css, text]));
      else {
        if (names.length === no.length) out.generic.push(css);
        yes.forEach(d => site(d).h.push(css));
        no.filter(d => PLAIN.test(d)).forEach(d => site(d).s.push(css));
      }
      continue;
    }
    if (!/#[@?$%]*#/.test(line)) networkRule(line, out);
  }
  out.generic = [...new Set(out.generic)].filter(s => !unhide.has(s));
  out.domains = [...new Set(out.domains)];
  return out;
}

function networkRule(line, out) {
  const allow = line.startsWith("@@");
  if (allow) line = line.slice(2);
  const m = line.match(/^(.*?)\$([~\w=,|.*-]+)$/), options = m ? m[2].split(",") : [];
  const pattern = (m ? m[1] : line).replace(/^\*+|\*+$/g, "");
  const domain = pattern.match(/^\|\|([a-z0-9._-]+)\^$/)?.[1], plain = domain && PLAIN.test(domain) ? domain : null;
  const cond = {}, types = [], notTypes = [];
  let pageOnly = false;
  for (const o of options) {
    const not = o[0] === "~", name = not ? o.slice(1) : o;
    if (TYPES[name]) (not ? notTypes : types).push(TYPES[name]);
    else if (name === "third-party" || name === "3p") cond.domainType = not ? "firstParty" : "thirdParty";
    else if (name === "match-case") cond.isUrlFilterCaseSensitive = true;
    else if (allow && name === "generichide") { if (plain) out.noGeneric.push(plain); pageOnly = true; }
    else if (name === "popup" && !not) { if (!allow && plain && !options.some(x => x.startsWith("domain="))) out.popups.push(plain); else if (!allow && !plain && pattern.length > 5 && !(/^\/.*\/$/.test(pattern) && /[\\()[\]{}^$|+?]/.test(pattern)) && options.every(x => x === "popup" || x === "third-party")) out.popupPatterns.push(pattern); pageOnly = true; }
    else if (name === "document" && !not) pageOnly = true;
    else if (name.startsWith("domain=")) {
      const all = name.slice(7).split("|"), yes = all.filter(d => PLAIN.test(d)), no = all.filter(d => d[0] === "~" && PLAIN.test(d.slice(1))).map(d => d.slice(1));
      if (all.some(d => d[0] !== "~") && !yes.length) return;
      if (yes.length) cond.initiatorDomains = yes;
      if (no.length) cond.excludedInitiatorDomains = no;
    } else return;
  }
  if (pageOnly && !types.length) return;
  if (!allow && plain && (!options.length || line.endsWith("^$third-party"))) { out.domains.push(plain); return; }
  if (pattern.length < 4 || /^\/.*\/$/.test(pattern) && /[\\()[\]{}^$|+?]/.test(pattern) || /[^\x21-\x7e]/.test(pattern) || pattern.startsWith("||*")) return;
  if (types.length) cond.resourceTypes = [...new Set(types)];
  else if (notTypes.length) cond.excludedResourceTypes = [...new Set([...notTypes, "main_frame"])];
  if (plain) cond.requestDomains = [plain]; else cond.urlFilter = pattern;
  out.net.push({ allow, cond });
}
globalThis.parseList = parseList;
