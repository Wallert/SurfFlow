"use strict";

function activeRoutingContext(data) {
  if (!data.proxyEnabled) return { sites: [], config: null };
  let sites = [];
  try { sites = Core.normalizeSites(data.proxySites || []); } catch { return { sites: [], config: null }; }
  if (!sites.length) return { sites: [], config: null };
  try { return { sites, config: Core.validateProxyConfig(data.proxyConfig) }; }
  catch { return { sites: [], config: null }; }
}
function canReuseActiveRoute(active, settings, candidate) {
  if (!active.config || !Core.matchesSite("cloudflare.com", active.sites)) return false;
  if (JSON.stringify(candidate) !== JSON.stringify(active.config)) return false;
  return ownsPAC(settings, Core.buildPACScript(active.sites, candidate));
}
function snapshotMatches(effective, snapshot) {
  const owned = effective.levelOfControl === "controlled_by_this_extension";
  return owned === snapshot.hadControl && (!owned || JSON.stringify(effective.value) === JSON.stringify(snapshot.value));
}
async function restoreDiagnosticLease(snapshot, pacWritten, data) {
  let failure = null;
  for (let attempt = 0; attempt < ROUTING_RESTORE_ATTEMPTS; attempt++) {
    try {
      if (!pacWritten) {
        const current = await proxyAPI("get", { incognito: false });
        if (controllable(current) && snapshotMatches(current, snapshot)) {
          failure = null;
          break;
        }
      }
      await restoreSnapshot(snapshot);
      failure = null;
      break;
    } catch (error) {
      failure = error;
      const current = await proxyAPI("get", { incognito: false }).catch(() => null);
      if (current && !controllable(current)) {
        controlLost = true;
        authConfigs = [];
        authAttempts.clear();
        await chrome.storage.session.remove("proxyTestLease").catch(() => {});
        if (data.proxyEnabled && data.proxySites?.length) {
          await publishStatus("error", "Проксі контролює інше розширення або політика / Proxy control was lost");
        }
        return null;
      }
    }
  }
  if (!failure) {
    await chrome.storage.session.remove("proxyTestLease").catch(() => {});
    return null;
  }
  const finalEffective = await proxyAPI("get", { incognito: false }).catch(() => null);
  if (finalEffective && controllable(finalEffective) && snapshotMatches(finalEffective, snapshot)) {
    await chrome.storage.session.remove("proxyTestLease").catch(() => {});
    return null;
  }
  await publishStatus("error", "Не вдалося відновити маршрутизацію / Failed to restore routing: " + failure.message);
  return failure;
}
function formatDiagnosticError(error) {
  if (error?.name === "AbortError") return "Час очікування вичерпано / Timeout";
  if (error?.name === "TypeError" && /fetch/i.test(error.message || "")) {
    return "Не вдалося підключитися через цей проксі (перевірте адресу, порт, тип проксі та авторизацію) / Could not connect through this proxy (check address, port, proxy type, and credentials)";
  }
  return error?.message || String(error);
}
async function testProxyConnection(candidate, diagnostic, expectedPac) {
  const { controller } = diagnostic;
  const { signal } = controller;
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    signal.throwIfAborted();
    const response = await fetch(TRACE_URL, { signal, cache: "no-store", credentials: "omit", redirect: "error" });
    if (!response.ok) throw new Error("HTTP " + response.status);
    const trace = await response.text();
    if (!/^ip=.+$/m.test(trace)) throw new Error("Некоректна відповідь тестового сервера / Invalid diagnostic response");
    const actual = await proxyAPI("get", { incognito: false });
    signal.throwIfAborted();
    if (!controllable(actual)) return { success: false, code: "PROXY_CONTROL_BLOCKED", error: "Proxy controlled elsewhere" };
    if (!ownsPAC(actual, expectedPac)) return { success: false, error: "Маршрутизацію змінено під час тесту / Routing changed during test" };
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
  if (diagnostic.profileId && diagnostic.deletions.has(diagnostic.profileId)) interruptDiagnostic(diagnostic);
}
async function runDiagnostic(config, diagnostic) {
  if (diagnostic.cancelled) return INTERRUPTED_TEST;
  const data = await chrome.storage.local.get([...CONFIG_KEYS, "activeProxyId"]);
  diagnostic.activeProxyId = data.activeProxyId;
  checkDiagnosticDeletion(diagnostic);
  if (diagnostic.cancelled) return INTERRUPTED_TEST;
  const candidate = Core.validateProxyConfig(config);
  const settings = await proxyAPI("get", { incognito: false });
  if (diagnostic.cancelled) return INTERRUPTED_TEST;
  if (!controllable(settings)) return { success: false, code: "PROXY_CONTROL_BLOCKED", error: "Proxy controlled elsewhere" };
  const active = activeRoutingContext(data);
  const reuseActive = canReuseActiveRoute(active, settings, candidate);
  const expectedPac = reuseActive
    ? Core.buildPACScript(active.sites, candidate)
    : Core.buildDiagnosticPACScript(candidate, active.sites, active.config);
  const snapshot = reuseActive ? null : {
    hadControl: settings.levelOfControl === "controlled_by_this_extension",
    value: settings.value
  };
  const startedAt = Date.now();
  const endpoint = { type: candidate.type, host: candidate.host, port: candidate.port };
  await recordDiagnostic({ state: "pending", checkedAt: startedAt, endpoint });
  let result, leaseInstalled = false, pacWritten = false;
  diagnostic.config = candidate;
  diagnostic.active = true;
  try {
    if (!reuseActive) {
      await chrome.storage.session.set({ proxyTestLease: snapshot });
      leaseInstalled = true;
      await proxyAPI("set", { value: { mode: "pac_script", pacScript: { data: expectedPac, mandatory: true } }, scope: "regular" });
      pacWritten = true;
      const applied = await proxyAPI("get", { incognito: false });
      if (!controllable(applied)) {
        result = { success: false, code: "PROXY_CONTROL_BLOCKED", error: "Proxy controlled elsewhere" };
      } else if (!ownsPAC(applied, expectedPac)) {
        throw new Error("Тимчасову маршрутизацію тесту не застосовано / Temporary test routing was not applied");
      }
    }
    if (!result) result = await testProxyConnection(candidate, diagnostic, expectedPac);
  } catch (error) {
    result = { success: false, error: formatDiagnosticError(error) };
  } finally {
    diagnostic.active = false;
    if (leaseInstalled) {
      const restoreError = await restoreDiagnosticLease(snapshot, pacWritten, data);
      if (restoreError && result?.success) result = { success: false, error: restoreError.message };
    }
  }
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
