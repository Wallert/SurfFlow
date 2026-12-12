const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Core = require('../src/shared/common.js');
function event() {
  const listeners = [];
  return { listeners, addListener(fn) { listeners.push(fn); }, emit(...args) { return listeners.map(fn => fn(...args)); } };
}
function evaluatePAC(source, host) {
  const context = vm.createContext({ dnsDomainIs: (value, suffix) => value.endsWith(suffix) });
  vm.runInContext(source, context);
  return context.FindProxyForURL('https://' + host + '/', host);
}
async function settle() { for (let i = 0; i < 12; i++) await new Promise(resolve => setImmediate(resolve)); }
async function createHarness(initial = {}, options = {}) {
  const changed = event(), proxyChanged = event();
  const state = { proxyEnabled: true, autoDetect: true, proxySites: ['example.com'], proxyConfig: { type: 'http', host: 'saved.proxy', port: 8080, username: 'saved', password: 'secret' }, ...initial };
  const session = structuredClone(options.session || {});
  const calls = [], reloads = [], notifications = [], badges = [], toolbarCalls = [];
  let effective = structuredClone(options.effective || { value: { mode: 'direct' }, levelOfControl: 'controllable_by_this_extension' });
  const chrome = { runtime: { id: 'test-extension', getURL: name => 'chrome-extension://test-extension/' + name, lastError: null, onInstalled: event(), onStartup: event(), onMessage: event() }, storage: { onChanged: changed }, proxy: { settings: { onChange: proxyChanged } }, action: { setBadgeText(value) { badges.push(value.text); toolbarCalls.push({method:'text',...value}); }, setBadgeBackgroundColor(value) { toolbarCalls.push({method:'color',...value}); }, setBadgeTextColor(value) { toolbarCalls.push({method:'textColor',...value}); }, setIcon(value) { toolbarCalls.push({method:'icon',...value}); }, setTitle(value) { toolbarCalls.push({method:'title',...value}); } }, webNavigation: { onErrorOccurred: event() }, webRequest: { onAuthRequired: event(), onCompleted: event(), onErrorOccurred: event() }, tabs: { get: async id => ({ id, url: options.tabURL || 'https://new.example/' }), reload: async id => reloads.push(id) }, notifications: { create: value => notifications.push(value) } };
  function area(data, name) {
    return {
      async get(keys) {
        if (keys === null) return structuredClone(data);
        const result = {};
        for (const key of typeof keys === 'string' ? [keys] : keys) if (Object.hasOwn(data, key)) result[key] = structuredClone(data[key]);
        return result;
      },
      async set(values) {
        if (control.failStatus && Object.hasOwn(values, 'proxyStatus')) throw new Error('status storage unavailable');
        if (control.failStorage && name === 'local') { control.failStorage = false; throw new Error('storage failed'); }
        const changes = {};
        for (const [key, value] of Object.entries(values)) {
          if (JSON.stringify(data[key]) !== JSON.stringify(value)) changes[key] = { oldValue: data[key], newValue: value };
          data[key] = structuredClone(value);
        }
        if (Object.keys(changes).length) changed.emit(changes, name);
      },
      async remove(keys) { for (const key of [].concat(keys)) delete data[key]; }
    };
  }
  const control = { failSet: 0, failClear: 0, failStorage: false, failStatus: false, fetch: async () => ({ ok: true, text: async () => 'ip=203.0.113.1\n' }) };
  chrome.storage.local = area(state, 'local'); chrome.storage.session = area(session, 'session');
  chrome.storage.local.QUOTA_BYTES = options.quota ?? 10 * 1024 * 1024;
  chrome.proxy.settings.get = (_, cb) => cb(structuredClone(effective));
  function fail(cb, message) { chrome.runtime.lastError = { message }; cb(); chrome.runtime.lastError = null; }
  chrome.proxy.settings.set = (details, cb) => {
    calls.push({ method: 'set', ...structuredClone(details) });
    if (control.failSet > 0) { control.failSet--; return fail(cb, 'set failed'); }
    if (!['controlled_by_this_extension', 'controllable_by_this_extension'].includes(effective.levelOfControl)) return cb();
    effective = { value: structuredClone(details.value), levelOfControl: 'controlled_by_this_extension' };
    cb(); proxyChanged.emit(effective);
  };
  chrome.proxy.settings.clear = (_, cb) => {
    calls.push({ method: 'clear' });
    if (control.failClear > 0) { control.failClear--; return fail(cb, 'clear failed'); }
    effective = structuredClone(options.underlying || { value: { mode: 'direct' }, levelOfControl: 'controllable_by_this_extension' });
    cb(); proxyChanged.emit(effective);
  };
  const context = vm.createContext({ chrome, console, URL, AbortController, TextEncoder, setTimeout, clearTimeout, structuredClone, crypto: require('node:crypto').webcrypto, fetch: (url, options) => url === chrome.runtime.getURL('public_suffix_list.dat') ? Promise.resolve({ ok: true, text: async () => fs.readFileSync(path.join(__dirname, '../public_suffix_list.dat'), 'utf8') }) : control.fetch(url, options) });
  context.importScripts = (...names) => { for (const name of names) { if(!require('../scripts/package-release.cjs').FILES.includes(name) || !name.startsWith('src/')) throw new Error('Unexpected import'); vm.runInContext(fs.readFileSync(path.join(__dirname, '..', name), 'utf8'), context); } };
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../background.js'), 'utf8'), context);
  await settle();
  const message = (payload, sender = { id: chrome.runtime.id }) => new Promise(resolve => {
    const keepAlive = chrome.runtime.onMessage.listeners[0](payload, sender, response => resolve(structuredClone(response)));
    if (!keepAlive && sender.id !== chrome.runtime.id) resolve(undefined);
  });
  const auth = details => new Promise(resolve => chrome.webRequest.onAuthRequired.listeners[0](details, value => resolve(structuredClone(value))));
  return { state, session, calls, reloads, notifications, badges, toolbarCalls, chrome, control, message, auth, get effective() { return effective; }, set effective(value) { effective = value; }, Core };
}
module.exports = { createHarness, evaluatePAC, settle };
