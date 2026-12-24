(() => {
  const neutral = { accent: "#4f46e5", background: "#f4f6f8", panel: "#ffffff", text: "#202833" };
  const voidTheme = { accent: "#8b5cf6", background: "#100e16", panel: "#1b1822", text: "#f5f2fa" };
  let branding = null;
  const rewritten = new WeakMap();

  function replaceBrandText(root = document.body) {
    if (!branding || !root) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const parent = node.parentElement;
      if (!parent || parent.closest("script,style,textarea,input,#brandingForm")) continue;
      if (rewritten.get(node) === node.nodeValue) continue;
      if (/voidbot|voidzer0|\bvoid\b|community bot|\bcommunity\b|\bcredits\b/i.test(node.nodeValue ?? "")) nodes.push(node);
    }
    for (const node of nodes) {
      node.nodeValue = (node.nodeValue ?? "").replace(/VOIDBOT|COMMUNITY BOT|VoidZer0|\bCommunity\b|\bVoid\b|\bCredits\b/gi, (match) => {
        if (/^(VOIDBOT|COMMUNITY BOT)$/i.test(match)) return match === match.toLocaleUpperCase() ? branding.botName.toLocaleUpperCase() : branding.botName;
        if (/^(VoidZer0|Community)$/i.test(match)) return branding.communityName;
        return branding.currencyName;
      });
      rewritten.set(node, node.nodeValue);
    }
    document.title = document.title.replace(/VoidBot|Community Bot|VoidZer0|\bCommunity\b/gi, (match) => {
      if (/^(VoidBot|Community Bot)$/i.test(match)) return branding.botName;
      return branding.communityName;
    });
  }

  function apply(loaded) {
    branding = loaded;
    const palette = branding.theme === "void" ? voidTheme : branding.theme === "custom"
      ? { accent: branding.accentColor, background: branding.backgroundColor, panel: branding.panelColor, text: branding.textColor }
      : neutral;
    const backgroundRgb = palette.background.match(/[\da-f]{2}/gi)?.map((part) => parseInt(part, 16)) ?? [16, 17, 24];
    const isLight = (backgroundRgb[0] * 299 + backgroundRgb[1] * 587 + backgroundRgb[2] * 114) / 1000 > 150;
    const root = document.documentElement;
    root.style.colorScheme = isLight ? "light" : "dark";
    root.style.setProperty("--purple", palette.accent);
    root.style.setProperty("--accent", palette.accent);
    root.style.setProperty("--bg", palette.background);
    root.style.setProperty("--panel", palette.panel);
    root.style.setProperty("--panel2", palette.panel);
    root.style.setProperty("--surface", palette.panel);
    root.style.setProperty("--surface-raised", palette.panel);
    root.style.setProperty("--text", palette.text);
    root.style.setProperty("--line", isLight ? "#dfe3e8" : "#342f3b");
    root.style.setProperty("--muted", isLight ? "#687586" : "#aaa4b5");
    root.style.setProperty("--purple-soft", `${palette.accent}${isLight ? "18" : "2a"}`);
    root.style.setProperty("--green", isLight ? "#16835d" : "#62d6a4");
    root.style.setProperty("--red", isLight ? "#c33e4d" : "#f28b98");
    if (branding.backgroundImageUrl) {
      document.body.style.backgroundImage = `linear-gradient(180deg, ${palette.background}dd, ${palette.background}ee), url("${branding.backgroundImageUrl}")`;
      document.body.style.backgroundSize = "cover";
      document.body.style.backgroundAttachment = "fixed";
    } else {
      document.body.style.removeProperty("background-image");
      document.body.style.removeProperty("background-size");
      document.body.style.removeProperty("background-attachment");
    }
    for (const mark of document.querySelectorAll(".mark")) {
      if (!mark.dataset.defaultLabel) mark.dataset.defaultLabel = mark.textContent ?? "◉";
      if (branding.logoUrl) {
        mark.textContent = "";
        mark.style.backgroundImage = `url("${branding.logoUrl}")`;
        mark.style.backgroundPosition = "center";
        mark.style.backgroundSize = "cover";
        mark.style.backgroundRepeat = "no-repeat";
      } else {
        mark.textContent = mark.dataset.defaultLabel;
        mark.style.removeProperty("background-image");
        mark.style.removeProperty("background-position");
        mark.style.removeProperty("background-size");
        mark.style.removeProperty("background-repeat");
      }
    }
    replaceBrandText();
  }
  window.applyCommunityBranding = apply;

  fetch("/api/branding", { credentials: "same-origin", cache: "no-store" })
    .then((response) => response.ok ? response.json() : null)
    .then((data) => { if (data) apply(data); })
    .catch(() => undefined);

  let applyingText = false;
  const observer = new MutationObserver((records) => {
    if (applyingText) return;
    if (!branding) return;
    applyingText = true;
    for (const record of records) {
      if (record.type === "characterData") replaceBrandText(record.target.parentElement);
      else for (const node of record.addedNodes) if (node.nodeType === Node.ELEMENT_NODE) replaceBrandText(node);
    }
    applyingText = false;
  });
  observer.observe(document.documentElement, { subtree: true, childList: true, characterData: true });
})();
