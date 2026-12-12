"use strict";

function proxyAPI(method, details) {
  return new Promise((resolve, reject) => chrome.proxy.settings[method](details, value => {
    const error = chrome.runtime.lastError;
    if (error) reject(new Error(error.message)); else resolve(value);
  }));
}
async function publishStatus(state, error = "") {
  const status = { state, error };
  try {
    await chrome.storage.local.set({ proxyStatus: status });
    await chrome.storage.session.remove("routingStatusFallback").catch(() => {});
  } catch {
    // A verified route can be active even when local storage is full.
    // Keep the same status available to new popups and later toolbar updates.
    await chrome.storage.session.set({ routingStatusFallback: status }).catch(() => {});
    await chrome.storage.local.remove("proxyStatus").catch(() => {});
  }
  await refreshToolbar(status).catch(() =>
    SurfFlowToolbar.render(SurfFlowToolbar.model({ state }), chrome.action).catch(() => {}));
}
async function refreshToolbar(status = null) {
  const data = await chrome.storage.local.get(["badgeDisplay", "proxySites", "proxyStatus", "proxyEnabled", "language"]);
  if (!status) status = (await chrome.storage.session.get("routingStatusFallback")).routingStatusFallback;
  let count = 0;
  try { count = Core.normalizeSites(data.proxySites || []).length; } catch {}
  const state = Core.routingState(data.proxyEnabled, status ?? data.proxyStatus);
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
