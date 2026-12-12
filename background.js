"use strict";
importScripts("src/shared/common.js", "src/background/toolbar.js");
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

// Classic worker scripts share this scope. Register all listeners before startup.
importScripts(
  "src/background/routing.js",
  "src/background/profiles.js",
  "src/background/diagnostics.js",
  "src/background/backup.js",
  "src/background/auto-detect.js"
);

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

chrome.webRequest.onAuthRequired.addListener((details, callback) => {
  ready.then(() => {
    if (!details.isProxy) return callback({});
    let host; try { host = Core.normalizeProxyHost(details.challenger?.host); } catch { return callback({}); }
    const port = Number(details.challenger.port);
    const isDiagnostic = !!pendingDiagnostic?.active &&
      details.url === TRACE_URL &&
      details.initiator === "chrome-extension://" + chrome.runtime.id;
    let config;
    if (isDiagnostic) {
      const candidate = pendingDiagnostic.config;
      if (candidate && candidate.host === host && candidate.port === port && candidate.username) config = candidate;
      else return callback({ cancel: true });
    } else {
      config = authConfigs.find(c => c.username && c.host === host && c.port === port);
      if (!config) return callback({});
    }
    const key = details.requestId + "|" + host + ":" + config.port;
    if (authAttempts.has(key)) return callback({ cancel: true });
    authAttempts.set(key, details.requestId);
    if (isDiagnostic) pendingDiagnostic.authSupplied = true;
    callback({ authCredentials: { username: config.username, password: config.password } });
  }).catch(() => callback({}));
}, { urls: ["http://*/*", "https://*/*"] }, ["asyncBlocking"]);
function forgetAuth(details) {
  for (const [key, id] of authAttempts) if (id === details.requestId) authAttempts.delete(key);
}
chrome.webRequest.onCompleted.addListener(forgetAuth, { urls: ["http://*/*", "https://*/*"] });
chrome.webRequest.onErrorOccurred.addListener(forgetAuth, { urls: ["http://*/*", "https://*/*"] });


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
