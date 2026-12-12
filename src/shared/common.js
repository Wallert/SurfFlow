/* Shared validation and PAC generation. No browser API side effects. */
(function (root) {
  "use strict";
  const TYPES = { socks5: "SOCKS5", socks4: "SOCKS", http: "PROXY", https: "HTTPS" };
  function labelsValid(host) {
    return host.length <= 253 && host.split(".").every(label =>
      label.length > 0 && label.length <= 63 && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label));
  }
  function normalizeDomain(value) {
    if (typeof value !== "string") return "";
    let text = value.trim().toLowerCase();
    // Domain fields accept domains only: no paths, ports or credentials.
    if (!text || /[\s/:@?#\\%\[\]]/.test(text)) return "";
    try { text = new URL(`http://${text}`).hostname; } catch { return ""; }
    const host = text.replace(/\.$/, "");
    // A repeated www label can identify a distinct host. Keep it literal so
    // round trips through the editor, storage and PAC cannot widen the rule.
    return host.startsWith("www.www.") ? host : host.replace(/^www\./, "");
  }
  function isValidDomain(host) {
    return typeof host === "string" && host.includes(".") && labelsValid(host);
  }
  // The caller supplies a URL-normalized host. Chromium bypasses PAC for these
  // destinations, even when a user explicitly includes them in a site list.
  function isDirectOnlyHost(host) {
    return host === "localhost" || host.endsWith(".localhost") || host === "0.0.0.0" ||
      /^(?:127\.\d+|169\.254)\.\d+\.\d+$/.test(host);
  }
  function normalizeSites(sites) {
    if (!Array.isArray(sites)) throw new Error("Потрібен список доменів / A domain list is required");
    const normalized = sites.map(normalizeDomain);
    if (normalized.some(isDirectOnlyHost)) throw new Error("Браузер завжди відкриває цю локальну адресу напряму / The browser always connects directly to this local address");
    if (normalized.some(host => !isValidDomain(host))) throw new Error("Некоректний домен / Invalid domain");
    return [...new Set(normalized)];
  }
  function parseSiteList(text) {
    const sites = [], invalidLines = [];
    String(text).split(/\r?\n/).forEach((line, index) => {
      if (!line.trim()) return;
      const domain = normalizeDomain(line);
      if (isDirectOnlyHost(domain)) {
        const n = index + 1;
        throw new Error("Рядок " + n + " містить локальну адресу з прямим підключенням / Line " + n + " contains a local address that the browser connects to directly");
      }
      if (!isValidDomain(domain)) invalidLines.push(index + 1);
      else sites.push(domain);
    });
    if (invalidLines.length) throw new Error(`Некоректні рядки / Invalid lines: ${invalidLines.join(", ")}`);
    return [...new Set(sites)];
  }
  function normalizeProxyHost(value) {
    let text = typeof value === "string" ? value.trim().toLowerCase() : "";
    if (!text || /[\s/@?#\\%]/.test(text)) throw new Error("Некоректна адреса проксі / Invalid proxy host");
    if (text.includes(":")) {
      if (!text.startsWith("[")) text = `[${text}]`;
      if (!/^\[[0-9a-f:.]+\]$/.test(text)) throw new Error("Некоректна IPv6-адреса / Invalid IPv6 host");
      try {
        const url = new URL(`http://${text}`);
        if (!url.hostname.startsWith("[") || url.port) throw new Error();
        return url.hostname;
      } catch { throw new Error("Некоректна IPv6-адреса / Invalid IPv6 host"); }
    }
    if (/[\[\]]/.test(text)) throw new Error("Некоректна адреса проксі / Invalid proxy host");
    try { text = new URL(`http://${text}`).hostname.replace(/\.$/, ""); } catch { text = ""; }
    if (!text || !labelsValid(text)) throw new Error("Некоректна адреса проксі / Invalid proxy host");
    return text;
  }
  function validateProxyConfig(config) {
    const type = typeof config?.type === "string" ? config.type.toLowerCase() : "";
    if (!Object.hasOwn(TYPES, type)) throw new Error("Невідомий тип проксі / Unknown proxy type");
    const host = normalizeProxyHost(config.host), port = Number(config.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Порт має бути 1–65535 / Port must be 1–65535");
    const username = String(config.username ?? ""), password = String(config.password ?? "");
    if (type.startsWith("socks") && (username || password)) throw new Error("Chrome не підтримує пароль SOCKS. Використайте HTTP/HTTPS або SOCKS без пароля / Chrome does not support SOCKS authentication");
    if (password && !username) throw new Error("Вкажіть користувача / Username is required");
    return { type, host, port, username, password };
  }
  function buildProxyString(config) {
    const c = validateProxyConfig(config);
    return `${TYPES[c.type]} ${c.host}:${c.port}`;
  }
  function matchesSite(host, sites) {
    const normalized = normalizeDomain(host);
    return !!normalized && sites.some(site => normalized === site || normalized.endsWith(`.${site}`));
  }
  function buildPACScript(sites, config) {
    const list = normalizeSites(sites);
    const route = list.length ? buildProxyString(config) : "DIRECT";
    const index = Object.fromEntries(list.map(site => [site, 1]));
    return `// SurfFlow managed PAC v3
var sites = ${JSON.stringify(index)};
function FindProxyForURL(url, host) {
  host = host.toLowerCase().replace(/\\.$/, "");
  for (;;) {
    if (Object.prototype.hasOwnProperty.call(sites, host)) return ${JSON.stringify(route)};
    var dot = host.indexOf(".");
    if (dot === -1) return "DIRECT";
    host = host.slice(dot + 1);
  }
}`;
  }
  function buildDiagnosticPACScript(candidate, activeSites = [], activeConfig = null) {
    const testRoute = buildProxyString(candidate);
    const list = normalizeSites(activeSites);
    const activeRoute = list.length && activeConfig ? buildProxyString(activeConfig) : "DIRECT";
    const index = Object.fromEntries(list.map(site => [site, 1]));
    return `// SurfFlow diagnostic PAC v1
var sites = ${JSON.stringify(index)};
function FindProxyForURL(url, host) {
  host = host.toLowerCase().replace(/\\.$/, "");
  if (host === "cloudflare.com") return ${JSON.stringify(testRoute)};
  for (;;) {
    if (Object.prototype.hasOwnProperty.call(sites, host)) return ${JSON.stringify(activeRoute)};
    var dot = host.indexOf(".");
    if (dot === -1) return "DIRECT";
    host = host.slice(dot + 1);
  }
}`;
  }
  function parseProxyString(value) {
    let text = String(value).trim(), type;
    if (/[\r\n]/.test(text)) return null;
    const scheme = text.match(/^([a-z][a-z0-9+.-]*):\/\//i);
    if (scheme) {
      type = scheme[1].toLowerCase();
      if (!Object.hasOwn(TYPES, type)) throw new Error("Непідтримувана схема проксі. Виберіть HTTP, HTTPS, SOCKS4 або SOCKS5. / Unsupported proxy scheme. Use HTTP, HTTPS, SOCKS4 or SOCKS5.");
      text = text.slice(scheme[0].length);
    }
    if (!scheme && text.includes(":") && /^[0-9a-f:.]+$/i.test(text)) {
      try { normalizeProxyHost(text); return null; }
      catch { /* An endpoint with a port or credentials is parsed below. */ }
    }
    function candidate(match, username, password) {
      if (!match || (password && !username)) return null;
      const port = Number(match[2]);
      if (port < 1 || port > 65535) return null;
      try {
        const host = normalizeProxyHost(match[1]);
        return { host, port, username, password, ...(type ? { type } : {}) };
      } catch { return null; }
    }
    const at = text.lastIndexOf("@");
    const provider = scheme && at >= 0 ? null : text.match(/^(\[[^\]]+\]|[^:@]+):(\d+)(?::([^:]*):(.*))?$/);
    const endpointFirst = provider && candidate(provider, provider[3] ?? "", provider[4] ?? "");
    if (at < 0) return endpointFirst;
    const auth = text.slice(0, at), colon = auth.indexOf(":");
    if (colon < 0) return endpointFirst;
    let username = auth.slice(0, colon), password = auth.slice(colon + 1);
    if (scheme) {
      try { username = decodeURIComponent(username); password = decodeURIComponent(password); } catch { return null; }
    }
    const endpoint = text.slice(at + 1).match(/^(\[[^\]]+\]|[^:@]+):(\d+)$/);
    const credentialsFirst = candidate(endpoint, username, password);
    if (endpointFirst && credentialsFirst) {
      throw new Error("Неоднозначний рядок проксі. Вкажіть повну адресу зі схемою або заповніть поля окремо. / Ambiguous proxy string. Include the URI scheme or fill in the fields separately.");
    }
    return credentialsFirst || endpointFirst;
  }
  const PROXY_PROFILE_KEYS = ["proxyProfiles", "activeProxyId", "proxyConfig"];
  const MAX_PROXY_NAME_LENGTH = 40;
  function normalizeProxyName(value = "") {
    if (typeof value !== "string" || value.trim().length > MAX_PROXY_NAME_LENGTH || /[\x00-\x1f\x7f]/.test(value.trim())) {
      throw new Error("Назва має містити до 40 символів в одному рядку / Use a single-line name of up to 40 characters");
    }
    return value.trim();
  }
  function proxyProfileState(settings) {
    if (Array.isArray(settings.proxyProfiles)) return { proxyProfiles: settings.proxyProfiles, activeProxyId: settings.activeProxyId ?? null };
    const config = settings.proxyConfig;
    return {
      proxyProfiles: config ? [{ id: "legacy", name: "", config }] : [],
      activeProxyId: config ? "legacy" : null
    };
  }
  function backupError() { return new Error("Некоректний формат резервної копії / Invalid backup format"); }
  function readBackupConfig(config) {
    if (!config || typeof config !== "object" || Array.isArray(config)) throw backupError();
    if (Object.hasOwn(config, "username") || Object.hasOwn(config, "password")) throw new Error("Копія не повинна містити логін або пароль / Backup must not contain credentials");
    if (!Number.isInteger(config.port)) throw new Error("Порт у JSON-копії має бути цілим числом / The port in a JSON backup must be an integer");
    return validateProxyConfig(config);
  }
  function withoutCredentials(config) {
    const { type, host, port } = validateProxyConfig(config);
    return { type, host, port };
  }
  function createBackup(settings) {
    const proxySites = normalizeSites(settings.proxySites || []);
    if (!Array.isArray(settings.proxyProfiles)) {
      const proxyConfig = settings.proxyConfig ? withoutCredentials(settings.proxyConfig) : null;
      return { format: "surfflow-backup", version: 1, settings: { proxySites, proxyConfig } };
    }
    const proxyProfiles = settings.proxyProfiles.map(({ id, name, config }) => ({ id, name, config: withoutCredentials(config) }));
    return { format: "surfflow-backup", version: 2, settings: { proxySites, proxyProfiles, activeProxyId: settings.activeProxyId ?? null } };
  }
  function parseBackup(value) {
    if (!value || value.format !== "surfflow-backup" || !value.settings || ![1, 2].includes(value.version)) throw backupError();
    const { proxySites, proxyConfig, proxyProfiles, activeProxyId } = value.settings;
    if (value.version === 1) {
      const config = proxyConfig === null ? null : readBackupConfig(proxyConfig);
      return { proxySites: normalizeSites(proxySites), proxyConfig: config, ...proxyProfileState({ proxyConfig: config }) };
    }
    if (!Array.isArray(proxyProfiles)) throw backupError();
    const ids = new Set();
    const profiles = proxyProfiles.map(profile => {
      if (!profile || typeof profile.id !== "string" || !/^[a-zA-Z0-9-]{1,64}$/.test(profile.id) || ids.has(profile.id)) throw backupError();
      ids.add(profile.id);
      return { id: profile.id, name: normalizeProxyName(profile.name), config: readBackupConfig(profile.config) };
    });
    if (activeProxyId !== null && !ids.has(activeProxyId)) throw backupError();
    const active = profiles.find(profile => profile.id === activeProxyId);
    return { proxySites: normalizeSites(proxySites), proxyProfiles: profiles, activeProxyId, proxyConfig: active?.config ?? null };
  }
  function routingState(enabled, status) {
    if (status?.state === "error") return "error";
    if (!enabled) return "disabled";
    return status?.state || "pending";
  }
  const api = { normalizeDomain, isValidDomain, isDirectOnlyHost, normalizeSites, parseSiteList, normalizeProxyHost, validateProxyConfig, buildProxyString, matchesSite, buildPACScript, buildDiagnosticPACScript, parseProxyString, PROXY_PROFILE_KEYS, normalizeProxyName, proxyProfileState, createBackup, parseBackup, routingState };
  root.SurfFlowCore = Object.freeze(api);
  if (typeof module !== "undefined") module.exports = api;
})(globalThis);
