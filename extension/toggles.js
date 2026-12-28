const LABELS = {
  ads: ["Ads", "Banners, video ads and sponsored boxes"],
  trackers: ["Trackers", "Scripts that follow you between sites"],
  cookies: ["Cookie banners", "Hidden, not accepted"],
  distractions: ["Distractions", "Chat bubbles, sign-up pop-ups, notification prompts"],
  social: ["Social buttons", "Share and like widgets"]
};
async function drawToggles(box) {
  const { on } = await chrome.storage.local.get({ on: DEFAULTS.on });
  for (const [key, [name, note]] of Object.entries(LABELS)) {
    const row = document.createElement("label"), text = document.createElement("span");
    const small = document.createElement("small"), input = document.createElement("input");
    row.className = "row"; small.textContent = note; text.append(name, small);
    input.type = "checkbox"; input.id = "t-" + key; input.checked = on[key];
    input.onchange = () => { on[key] = input.checked; chrome.storage.local.set({ on }); };
    row.append(text, input); box.append(row);
  }
}
