"use strict";

function mergeProfileValue(current, original, submitted, key = value => value) {
  if (key(submitted) === key(original)) return current;
  if (key(current) !== key(original) && key(current) !== key(submitted)) {
    throw Object.assign(new Error("Профіль вже змінено / Proxy profile has changed"), { code: "PROXY_PROFILE_CONFLICT" });
  }
  return submitted;
}
function proxyConfigKey(config) {
  try { return JSON.stringify(Core.validateProxyConfig(config)); }
  catch { return JSON.stringify(config); }
}
async function saveProxyProfile({ config, profileId, name, baseProfile }) {
  config = Core.validateProxyConfig(config);
  const { proxyProfiles, activeProxyId } = await chrome.storage.local.get(Core.PROXY_PROFILE_KEYS);
  const id = profileId === undefined ? activeProxyId : profileId;
  const previous = id === null ? null : findProxyProfile(proxyProfiles, id);
  name = Core.normalizeProxyName(name ?? previous?.name);
  if (previous && baseProfile?.id === id) {
    name = mergeProfileValue(previous.name ?? "", baseProfile.name ?? "", name);
    // Keep connection fields together so concurrent edits cannot mix a server and credentials.
    config = mergeProfileValue(previous.config, baseProfile.config, config, proxyConfigKey);
  }
  const profile = { id: previous?.id ?? crypto.randomUUID(), name, config };
  const profiles = previous ? proxyProfiles.map(item => item.id === id ? profile : item) : [...proxyProfiles, profile];
  const isActive = previous ? id === activeProxyId : activeProxyId === null;
  if (isActive) {
    const changes = { proxyProfiles: profiles, activeProxyId: profile.id };
    if (id === activeProxyId && JSON.stringify(previous?.config) === JSON.stringify(config)) {
      await chrome.storage.local.set(changes);
    } else await mutate({ ...changes, proxyConfig: config });
  } else await chrome.storage.local.set({ proxyProfiles: profiles });
  return { success: true, profileId: profile.id };
}
function findProxyProfile(profiles, id) {
  const profile = profiles.find(item => item.id === id);
  if (!profile) throw Object.assign(new Error("Цей проксі вже видалено / This proxy was removed"), { code: "PROXY_PROFILE_MISSING" });
  return profile;
}
async function activateProxyProfile({ profileId }) {
  const { proxyProfiles, activeProxyId } = await chrome.storage.local.get(["proxyProfiles", "activeProxyId"]);
  const profile = findProxyProfile(proxyProfiles, profileId);
  if (profile.id === activeProxyId) return { success: true };
  return mutate({ activeProxyId: profile.id, proxyConfig: profile.config });
}
async function removeProxyProfile({ profileId }) {
  const { proxyProfiles, activeProxyId } = await chrome.storage.local.get(["proxyProfiles", "activeProxyId"]);
  const id = profileId === undefined ? activeProxyId : profileId;
  if (id === null && profileId === undefined) return { success: true };
  findProxyProfile(proxyProfiles, id);
  const profiles = proxyProfiles.filter(profile => profile.id !== id);
  if (id === activeProxyId) return mutate({ proxyProfiles: profiles, activeProxyId: null, proxyConfig: null, proxyEnabled: false });
  await chrome.storage.local.set({ proxyProfiles: profiles });
  return { success: true };
}
