"use strict";

// The list is packaged with the extension. Never send a failed hostname to a lookup service.
let suffixRules;
async function isPublicSuffix(domain) {
  if (!suffixRules) {
    const response = await fetch(chrome.runtime.getURL("public_suffix_list.dat"));
    if (!response.ok) throw new Error("Public Suffix List unavailable");
    const rules = new Set();
    for (const line of (await response.text()).split(/\r?\n/)) {
      const rule = line.trim();
      if (!rule || rule.startsWith("//")) continue;
      const prefix = rule.startsWith("!") ? "!" : rule.startsWith("*.") ? "*." : "";
      const host = new URL("http://" + rule.slice(prefix.length)).hostname;
      rules.add(prefix + host);
    }
    suffixRules = rules;
  }
  const parent = domain.slice(domain.indexOf(".") + 1);
  return !suffixRules.has("!" + domain) && (suffixRules.has(domain) || suffixRules.has("*." + parent));
}
chrome.webNavigation.onErrorOccurred.addListener(details => {
  if (details.frameId !== 0 || !BLOCK_ERRORS.has(details.error)) return;
  enqueue(async () => {
    let url; try { url = new URL(details.url); } catch { return; }
    if (!/^https?:$/.test(url.protocol)) return;
    const domain = Core.normalizeDomain(url.hostname);
    // Avoid automatically forwarding common local names and private IPv4 hosts.
    const privateIPv4 = /^(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}$/.test(domain);
    if (!Core.isValidDomain(domain) || Core.isDirectOnlyHost(domain) || privateIPv4 || /(?:^|\.)(?:local|lan|internal|home|home\.arpa)$/.test(domain)) return;
    const data = await chrome.storage.local.get([...CONFIG_KEYS, "autoDetect"]);
    if (!data.proxyEnabled || !data.autoDetect || !data.proxyConfig || Core.matchesSite(domain, data.proxySites || [])) return;
    if (await isPublicSuffix(domain)) return;
    let tab;
    try { tab = await chrome.tabs.get(details.tabId); } catch { return; }
    if (tab.incognito || tab.url !== details.url) return;
    try { await mutate({ proxySites: [...(data.proxySites || []), domain] }); }
    catch { return; } // mutate has already reported the effective routing state.
    // Only retry the navigation that failed, never an unrelated later page.
    try { tab = await chrome.tabs.get(details.tabId); } catch { return; }
    if (tab.url !== details.url) return;
    try {
      await chrome.tabs.reload(details.tabId);
      const { language } = await chrome.storage.local.get("language");
      await chrome.notifications.create({ type: "basic", iconUrl: "icons/icon128.png", title: "SurfFlow", message: language === "en" ? domain + ": proxy route added; retrying." : domain + ": додано маршрут через проксі; повторне завантаження." });
    } catch { /* The route is already applied even if the tab or notification is gone. */ }
  }).catch(() => {});
});
