"use strict";
importScripts("common.js", "toolbar.js");
const Core = SurfFlowCore;
const DEFAULTS = { proxyEnabled: false, autoDetect: true, badgeDisplay: "count", proxySites: [], proxyConfig: { type: "socks5", host: "127.0.0.1", port: 9150 } };
const CONFIG_KEYS = ["proxyEnabled", "proxySites", "proxyConfig"];
const BLOCK_ERRORS = new Set(["net::ERR_CONNECTION_REFUSED", "net::ERR_NAME_NOT_RESOLVED", "net::ERR_CONNECTION_TIMED_OUT", "net::ERR_CONNECTION_RESET", "net::ERR_ADDRESS_UNREACHABLE", "net::ERR_TIMED_OUT"]);
let operationQueue = Promise.resolve(), appliedKey = "", pendingDiagnostic = null;
let authConfigs = [];
const TRACE_URL = "https://cloudflare.com/cdn-cgi/trace";
const INTERRUPTED_TEST = { success: false, error: "Тест перервано / Test interrupted" };
const ROUTING_RESTORE_ATTEMPTS = 3;
const authAttempts = new Map();
let controlLost = false;
function enqueue(task) {
  const result = operationQueue.then(task);
  operationQueue = result.catch(() => {});
  return result;
}
function proxyAPI(method, details) {
  return new Promise((resolve, reject) => chrome.proxy.settings[method](details, value => {
    const error = chrome.runtime.lastError;
    if (error) reject(new Error(error.message)); else resolve(value);
  }));
}
async function publishStatus(state, error = "") {
  try { await chrome.storage.local.set({ proxyStatus: { state, error } }); }
  catch {
    if (state === "disabled") {
      // The override was successfully released. Discard the previous status
      // even when storage has no space for a replacement.
      await chrome.storage.local.remove("proxyStatus").catch(() => {});
    }
    const fallback = state === "disabled" ? "disabled" : "error";
    await refreshToolbar({ state: fallback }).catch(() =>
      SurfFlowToolbar.render(SurfFlowToolbar.model({ state: fallback }), chrome.action).catch(() => {}));
    return;
  }
  await refreshToolbar({ state }).catch(() => {});
}
async function refreshToolbar(status = null) {
  const data = await chrome.storage.local.get(["badgeDisplay", "proxySites", "proxyStatus", "proxyEnabled", "language"]);
  let count = 0;
  try { count = Core.normalizeSites(data.proxySites || []).length; } catch {}
  const state = status?.state ?? Core.routingState(data.proxyEnabled, data.proxyStatus);
  await SurfFlowToolbar.render(SurfFlowToolbar.model({ state, count, display: data.badgeDisplay, language: data.language }), chrome.action);
}
function signature(data) { return JSON.stringify(CONFIG_KEYS.map(key => data[key])); }
function controllable(settings) {
  return settings.levelOfControl === "controllable_by_this_extension" || settings.levelOfControl === "controlled_by_this_extension";
}
function ownsPAC(settings, pac) {
  return settings.levelOfControl === "controlled_by_this_extension" &&
    settings.value?.mode === "pac_script" && settings.value.pacScript?.mandatory === true &&
    settings.value.pacScript.data === pac;
}
function routingPlan(data) {
  const sites = data.proxyEnabled ? Core.normalizeSites(data.proxySites || []) : [];
  if (!data.proxyEnabled || !sites.length) {
    return { state: data.proxyEnabled ? "empty" : "disabled" };
  }
  const config = Core.validateProxyConfig(data.proxyConfig);
  return { state: "active", config, pac: Core.buildPACScript(sites, config) };
}
function routingMatches(settings, plan) {
  return plan.pac ? ownsPAC(settings, plan.pac) : settings.levelOfControl !== "controlled_by_this_extension";
}
async function publishAppliedRouting(data, plan) {
  authConfigs = plan.config ? [plan.config] : [];
  authAttempts.clear();
  controlLost = false;
  appliedKey = signature(data);
  await chrome.storage.session.remove("proxyTestLease").catch(() => {});
  await publishStatus(plan.state);
}
async function writeRouting(plan, effective) {
  if (plan.pac && !controllable(effective)) {
    controlLost = true;
    authConfigs = [];
    throw new Error("Проксі керується політикою або іншим розширенням / Proxy controlled by policy or another extension");
  }
  const previousAuth = authConfigs;
  if (plan.config) authConfigs = [plan.config];
  try {
    if (plan.pac) {
      await proxyAPI("set", { value: { mode: "pac_script", pacScript: { data: plan.pac, mandatory: true } }, scope: "regular" });
    } else {
      // Release our override, retaining OS, policy and other extension settings.
      await proxyAPI("clear", { scope: "regular" });
    }
    const actual = await proxyAPI("get", { incognito: false });
    if (!routingMatches(actual, plan)) throw new Error("Маршрутизацію не застосовано / Routing was not applied");
  } catch (error) { authConfigs = previousAuth; throw error; }
}
async function applyNow(data = null) {
  data ??= await chrome.storage.local.get(CONFIG_KEYS);
  const plan = routingPlan(data);
  const effective = plan.pac ? await proxyAPI("get", { incognito: false }) : null;
  await writeRouting(plan, effective);
  await publishAppliedRouting(data, plan);
}
async function restoreSnapshot(snapshot) {
  if (snapshot.hadControl) await proxyAPI("set", { value: snapshot.value, scope: "regular" });
  else await proxyAPI("clear", { scope: "regular" });
  const effective = await proxyAPI("get", { incognito: false });
  const owned = effective.levelOfControl === "controlled_by_this_extension";
  if (owned !== snapshot.hadControl || (owned && JSON.stringify(effective.value) !== JSON.stringify(snapshot.value))) {
    throw new Error("Попередню маршрутизацію не відновлено / Previous routing was not restored");
  }
  return effective;
}
async function recoverPendingTest() {
  const { proxyTestLease } = await chrome.storage.session.get("proxyTestLease");
  if (!proxyTestLease) return false;
  await restoreSnapshot(proxyTestLease);
  await chrome.storage.session.remove("proxyTestLease");
  authAttempts.clear();
  return true;
}
async function reconcileRouting(data) {
  const plan = routingPlan(data);
  let failure;
  for (let attempt = 0; attempt < ROUTING_RESTORE_ATTEMPTS; attempt++) {
    try {
      const effective = await proxyAPI("get", { incognito: false });
      if (!routingMatches(effective, plan)) await writeRouting(plan, effective);
      await publishAppliedRouting(data, plan);
      return;
    } catch (error) { failure = error; }
  }
  // A write can report an error after taking effect. Confirm the final state.
  const effective = await proxyAPI("get", { incognito: false });
  if (!routingMatches(effective, plan)) throw failure;
  await publishAppliedRouting(data, plan);
}
async function mutate(changes) {
  const before = await chrome.storage.local.get([...new Set([...CONFIG_KEYS, ...Object.keys(changes)])]);
  const next = { ...before, ...changes };
  if (next.proxyEnabled) Core.validateProxyConfig(next.proxyConfig);
  if (next.proxyEnabled || Object.hasOwn(changes, "proxySites")) Core.normalizeSites(next.proxySites || []);
  let persisted = false;
  try {
    await chrome.storage.local.set(changes);
    persisted = true;
    await applyNow(next);
  } catch (error) {
    try {
      if (persisted) await chrome.storage.local.set(before);
      await reconcileRouting(before);
    } catch (rollbackError) {
      authConfigs = [];
      authAttempts.clear();
      appliedKey = "";
      await publishStatus("error", error.message + "; відновлення / restore: " + rollbackError.message);
      throw new Error(error.message + "; не вдалося відновити / restoration failed: " + rollbackError.message);
    }
    throw error;
  }
  return { success: true };
}
async function initialize() {
  const stored = await chrome.storage.local.get(null), missing = {};
  for (const key of Object.keys(DEFAULTS)) if (stored[key] === undefined) missing[key] = DEFAULTS[key];
  if (Array.isArray(stored.proxySites)) {
    const routable = stored.proxySites.filter(site => !Core.isDirectOnlyHost(Core.normalizeDomain(site)));
    if (routable.length !== stored.proxySites.length) missing.proxySites = routable;
  }
  if (!Array.isArray(stored.proxyProfiles)) Object.assign(missing, Core.proxyProfileState({ ...stored, ...missing }));
  if (Object.keys(missing).length) await chrome.storage.local.set(missing);
  await chrome.storage.local.remove("pendingRetry");
  const data = await chrome.storage.local.get(CONFIG_KEYS);
  if (stored.proxyLastTest?.state === "pending") {
    await recordDiagnostic({ ...stored.proxyLastTest, state: "interrupted", checkedAt: Date.now(), error: INTERRUPTED_TEST.error });
  }
  if (data.proxyEnabled && data.proxyConfig) {
    try { authConfigs = [Core.validateProxyConfig(data.proxyConfig)]; } catch { authConfigs = []; }
  }
  // Recover a test whose worker stopped before its finally block.
  await recoverPendingTest();
  await applyNow();
}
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
const ready = enqueue(initialize).catch(error => publishStatus("error", error.message));
chrome.runtime.onInstalled.addListener(() => enqueue(() => applyNow()).catch(error => publishStatus("error", error.message)));
chrome.runtime.onStartup.addListener(() => enqueue(() => applyNow()).catch(error => publishStatus("error", error.message)));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (Object.hasOwn(changes, "badgeDisplay") || Object.hasOwn(changes, "language")) enqueue(() => refreshToolbar()).catch(() => {});
  if (!CONFIG_KEYS.some(key => Object.hasOwn(changes, key))) return;
  enqueue(async () => {
    const data = await chrome.storage.local.get(CONFIG_KEYS);
    if (signature(data) !== appliedKey) await applyNow(data);
  }).catch(error => publishStatus("error", error.message));
});
chrome.proxy.settings.onChange.addListener(() => {
  enqueue(async () => {
    const data = await chrome.storage.local.get(CONFIG_KEYS);
    if (!data.proxyEnabled || !data.proxySites?.length) return;
    const settings = await proxyAPI("get", { incognito: false });
    if (!controllable(settings)) {
      controlLost = true;
      authConfigs = []; authAttempts.clear();
      await publishStatus("error", "Проксі контролює інше розширення або політика / Proxy control was lost");
    } else if (controlLost || settings.levelOfControl === "controllable_by_this_extension") {
      await applyNow(data);
    }
  }).catch(error => publishStatus("error", error.message));
});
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
chrome.webRequest.onAuthRequired.addListener((details, callback) => {
  ready.then(() => {
    if (!details.isProxy) return callback({});
    let host; try { host = Core.normalizeProxyHost(details.challenger?.host); } catch { return callback({}); }
    const config = authConfigs.find(c => c.username && c.host === host && c.port === Number(details.challenger.port));
    if (!config) return callback({});
    const key = details.requestId + "|" + host + ":" + config.port;
    if (authAttempts.has(key)) return callback({ cancel: true });
    authAttempts.set(key, details.requestId);
    if (pendingDiagnostic && details.url === TRACE_URL && details.initiator === "chrome-extension://" + chrome.runtime.id) pendingDiagnostic.authSupplied = true;
    callback({ authCredentials: { username: config.username, password: config.password } });
  }).catch(() => callback({}));
}, { urls: ["http://*/*", "https://*/*"] }, ["asyncBlocking"]);
function forgetAuth(details) {
  for (const [key, id] of authAttempts) if (id === details.requestId) authAttempts.delete(key);
}
chrome.webRequest.onCompleted.addListener(forgetAuth, { urls: ["http://*/*", "https://*/*"] });
chrome.webRequest.onErrorOccurred.addListener(forgetAuth, { urls: ["http://*/*", "https://*/*"] });
async function canTestActiveRoute(candidate, profileId) {
  const settings = await proxyAPI("get", { incognito: false });
  if (!controllable(settings)) return { code: "PROXY_CONTROL_BLOCKED", error: "Proxy controlled elsewhere" };
  const data = await chrome.storage.local.get([...CONFIG_KEYS, "activeProxyId"]);
  const sites = Core.normalizeSites(data.proxySites || []);
  if ((profileId === undefined || (profileId !== null && profileId === data.activeProxyId)) &&
      data.proxyEnabled && Core.matchesSite("cloudflare.com", sites) &&
      JSON.stringify(candidate) === JSON.stringify(Core.validateProxyConfig(data.proxyConfig)) &&
      ownsPAC(settings, Core.buildPACScript(sites, candidate))) return null;
  return { code: "TEST_ROUTE_REQUIRED", error: "Test requires an active route for cloudflare.com through this saved proxy." };
}
async function testProxyConnection(candidate, diagnostic) {
  const { controller } = diagnostic;
  const { signal } = controller;
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    signal.throwIfAborted();
    const response = await fetch(TRACE_URL, { signal, cache: "no-store", credentials: "omit", redirect: "error" });
    if (!response.ok) throw new Error("HTTP " + response.status);
    const trace = await response.text();
    if (!/^ip=.+$/m.test(trace)) throw new Error("Некоректна відповідь тестового сервера / Invalid diagnostic response");
    const changed = await canTestActiveRoute(candidate, diagnostic.profileId);
    signal.throwIfAborted();
    if (changed) return { success: false, ...changed };
    const country = trace.match(/^loc=([A-Z]{2})\r?$/m)?.[1];
    const result = { success: true, country: country && country !== "XX" ? country : null };
    if (candidate.username && !diagnostic.authSupplied) result.authUnverified = true;
    return result;
  } finally { clearTimeout(timer); }
}
async function recordDiagnostic(value) {
  // Optional history must never change the success/failure of a network operation.
  try { await chrome.storage.local.set({ proxyLastTest: value }); } catch {}
}
function interruptDiagnostic(diagnostic) {
  if (!diagnostic || diagnostic !== pendingDiagnostic) return;
  diagnostic.cancelled = true;
  diagnostic.controller.abort();
}
function checkDiagnosticDeletion(diagnostic) {
  const id = diagnostic.activeProxyId;
  if (id && (diagnostic.deletions.has(id) || diagnostic.deletions.has(undefined))) interruptDiagnostic(diagnostic);
}
async function runDiagnostic(config, diagnostic) {
  if (diagnostic.cancelled) return INTERRUPTED_TEST;
  ({ activeProxyId: diagnostic.activeProxyId } = await chrome.storage.local.get("activeProxyId"));
  checkDiagnosticDeletion(diagnostic);
  if (diagnostic.cancelled) return INTERRUPTED_TEST;
  const candidate = Core.validateProxyConfig(config);
  const unavailable = await canTestActiveRoute(candidate, diagnostic.profileId);
  if (diagnostic.cancelled) return INTERRUPTED_TEST;
  if (unavailable) return { success: false, ...unavailable };
  const startedAt = Date.now();
  const endpoint = { type: candidate.type, host: candidate.host, port: candidate.port };
  await recordDiagnostic({ state: "pending", checkedAt: startedAt, endpoint });
  let result;
  try { result = await testProxyConnection(candidate, diagnostic); }
  catch (error) { result = { success: false, error: error.name === "AbortError" ? "Час очікування вичерпано / Timeout" : error.message }; }
  if (diagnostic.cancelled) result = INTERRUPTED_TEST;
  await recordDiagnostic({
    state: diagnostic.cancelled ? "interrupted" : result.success ? "success" : "error", checkedAt: Date.now(),
    durationMs: Date.now() - startedAt, endpoint,
    ...(result.success ? { country: result.country } : {}),
    ...(result.authUnverified ? { authUnverified: true } : {}),
    ...(result.error ? { error: result.error } : {})
  });
  return result;
}
function backupQuotaError() {
  return Object.assign(new Error("Резервна копія не поміститься у сховище браузера / Backup exceeds browser storage capacity"), { code: "BACKUP_QUOTA" });
}
async function checkBackupSpace(changes) {
  const projected = { ...await chrome.storage.local.get(null), ...changes };
  const encoder = new TextEncoder();
  const bytesFor = value => encoder.encode(JSON.stringify(value)).length;
  let bytes = encoder.encode("proxyStatus").length + Math.max(
    Object.hasOwn(projected, "proxyStatus") ? bytesFor(projected.proxyStatus) : 0,
    bytesFor({ state: "disabled", error: "" })
  );
  for (const [key, value] of Object.entries(projected)) {
    if (key !== "proxyStatus") bytes += encoder.encode(key).length + bytesFor(value);
  }
  if (bytes > chrome.storage.local.QUOTA_BYTES) throw backupQuotaError();
}
async function prepareBackupRestore(backup) {
  const changes = { ...Core.parseBackup(backup), proxyEnabled: false };
  await checkBackupSpace(changes);
  return changes;
}
const handlers = Object.freeze({
  ADD_SITE: async message => {
    const [domain] = Core.normalizeSites([message.domain]);
    const { proxySites = [] } = await chrome.storage.local.get("proxySites");
    return mutate({ proxySites: [...new Set([...proxySites, domain])] });
  },
  REMOVE_SITE: async message => {
    const { proxySites = [] } = await chrome.storage.local.get("proxySites");
    return mutate({ proxySites: proxySites.filter(site => site !== Core.normalizeDomain(message.domain)) });
  },
  REPLACE_SITES: async message => {
    let sites = Core.normalizeSites(message.sites);
    if (Object.hasOwn(message, "baseSites")) {
      const base = new Set(Core.normalizeSites(message.baseSites));
      const stored = await chrome.storage.local.get("proxySites");
      const current = new Set(Core.normalizeSites(stored.proxySites || []));
      // Apply the editor's additions and deletions to the latest list.
      sites = [...new Set([...sites.filter(site => !base.has(site) || current.has(site)),
        ...[...current].filter(site => !base.has(site))])];
    }
    await mutate({ proxySites: sites });
    return { success: true, sites };
  },
  SET_PROXY_ENABLED: message => {
    if (typeof message.enabled !== "boolean") throw new Error("Потрібне логічне значення / Boolean required");
    return mutate({ proxyEnabled: message.enabled });
  },
  SAVE_PROXY_CONFIG: saveProxyProfile,
  ACTIVATE_PROXY_PROFILE: activateProxyProfile,
  SET_BADGE_DISPLAY: async message => {
    if (!["count", "status"].includes(message.display)) throw new Error("Некоректний режим значка / Invalid badge display mode");
    await chrome.storage.local.set({ badgeDisplay: message.display });
    await refreshToolbar().catch(() => {});
    return { success: true };
  },
  CLEAR_PROXY_CONFIG: removeProxyProfile
});
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || !message || typeof message.action !== "string") return false;
  let operation;
  if (message.action === "TEST_PROXY") {
    if (pendingDiagnostic) { sendResponse({ success: false, error: "Тест уже виконується / Test already running" }); return false; }
    const diagnostic = { controller: new AbortController(), profileId: message.profileId, authSupplied: false, cancelled: false, deletions: new Set() };
    pendingDiagnostic = diagnostic;
    operation = enqueue(() => runDiagnostic(message.config, diagnostic)).finally(() => { pendingDiagnostic = null; });
  } else if (message.action === "CHECK_BACKUP_SPACE") {
    operation = prepareBackupRestore(message.backup).then(() => ({ success: true }));
  } else if (message.action === "RESTORE_BACKUP") {
    const diagnostic = pendingDiagnostic;
    const prepared = prepareBackupRestore(message.backup).then(changes => {
      interruptDiagnostic(diagnostic);
      return changes;
    });
    prepared.catch(() => {}); // The queue may still be waiting for a diagnostic.
    operation = enqueue(async () => {
      const changes = await prepared;
      await checkBackupSpace(changes);
      try { return await mutate(changes); }
      catch (error) {
        if (/quota/i.test(error.message)) throw backupQuotaError();
        throw error;
      }
    });
  } else if (Object.hasOwn(handlers, message.action)) {
    if (message.action === "SET_PROXY_ENABLED" && message.enabled === false) interruptDiagnostic(pendingDiagnostic);
    if (message.action === "CLEAR_PROXY_CONFIG" && pendingDiagnostic) {
      pendingDiagnostic.deletions.add(message.profileId);
      checkDiagnosticDeletion(pendingDiagnostic);
    }
    operation = enqueue(() => handlers[message.action](message));
  }
  else { sendResponse({ success: false, error: "Невідома дія / Unknown action" }); return false; }
  operation.then(sendResponse, error => sendResponse({ success: false, error: error.message, ...(error.code ? { code: error.code } : {}) }));
  return true;
});
