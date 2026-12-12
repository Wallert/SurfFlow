const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHarness, evaluatePAC, settle } = require('./harness.cjs');
const candidate = { type: 'http', host: 'candidate.proxy', port: 3128, username: 'candidate', password: 'new' };
function deferred() { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; }
test('Concurrent site additions do not overwrite each other', async () => {
  const h = await createHarness();
  const results = await Promise.all(['one.test', 'two.test', 'three.test'].map(domain => h.message({ action: 'ADD_SITE', domain })));
  assert.ok(results.every(r => r.success)); assert.equal(h.state.proxySites.length, 4);
});
test('A diagnostic uses the effective saved route without installing a temporary PAC', async () => {
  const h = await createHarness({proxySites:['example.com','cloudflare.com']}), gate = deferred(), started = deferred();
  const before = structuredClone(h.effective), calls = h.calls.length;
  h.control.fetch = async () => { started.resolve(); await gate.promise; return {ok:true,text:async ()=>'ip=203.0.113.1'}; };
  const testing = h.message({action:'TEST_PROXY',config:h.state.proxyConfig});
  await started.promise;
  assert.deepEqual(h.effective,before); assert.equal(h.calls.length,calls); assert.equal(h.session.proxyTestLease,undefined);
  assert.equal((await h.message({action:'TEST_PROXY',config:candidate})).success,false);
  const mutation = h.message({action:'ADD_SITE',domain:'queued.test'});
  await settle(); assert.ok(!h.state.proxySites.includes('queued.test'));
  gate.resolve(); assert.ok((await testing).success); assert.ok((await mutation).success);
});
test('Disabling routing aborts a pending diagnostic and records the interruption', async () => {
  const h = await createHarness({proxySites:['cloudflare.com']}), started = deferred();
  h.control.fetch = (_url, {signal}) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), {once:true});
    started.resolve();
  });
  const testing = h.message({action:'TEST_PROXY',config:h.state.proxyConfig});
  await started.promise;
  const disabling = h.message({action:'SET_PROXY_ENABLED',enabled:false});
  assert.match((await testing).error, /Test interrupted/);
  assert.equal((await disabling).success, true);
  assert.equal(h.state.proxyLastTest.state, 'interrupted');
  assert.equal(h.state.proxyStatus.state, 'disabled');
  assert.equal(h.effective.levelOfControl, 'controllable_by_this_extension');
});
test('Disabling routing can cancel a queued diagnostic before it fetches', async () => {
  const h = await createHarness({proxySites:['cloudflare.com']});
  let fetched = false;
  h.control.fetch = async () => { fetched = true; };
  const testing = h.message({action:'TEST_PROXY',config:h.state.proxyConfig});
  const disabling = h.message({action:'SET_PROXY_ENABLED',enabled:false});
  assert.match((await testing).error, /Test interrupted/);
  assert.equal((await disabling).success, true);
  assert.equal(fetched, false);
});
for (const action of ['CLEAR_PROXY_CONFIG', 'RESTORE_BACKUP']) {
  test(action + ' interrupts a pending diagnostic before disabling routes', async () => {
    const h = await createHarness({proxySites:['cloudflare.com']}), started = deferred();
    h.control.fetch = (_url, {signal}) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), {once:true});
      started.resolve();
    });
    const testing = h.message({action:'TEST_PROXY',config:h.state.proxyConfig});
    await started.promise;
    const stop = h.message({action,profileId:h.state.activeProxyId,backup:h.Core.createBackup(h.state)});
    assert.match((await testing).error, /Test interrupted/);
    assert.equal((await stop).success, true);
    assert.equal(h.state.proxyEnabled, false);
    assert.equal(h.state.proxyLastTest.state, 'interrupted');
  });
}
test('Deleting an inactive profile or checking backup space leaves the running test alone', async () => {
  const h = await createHarness({proxySites:['cloudflare.com']}), started = deferred(), release = deferred();
  const inactive = await h.message({action:'SAVE_PROXY_CONFIG',config:candidate,profileId:null});
  h.control.fetch = async (_url, {signal}) => {
    started.resolve();
    await release.promise;
    assert.equal(signal.aborted, false);
    return {ok:true,text:async()=> 'ip=203.0.113.1'};
  };
  const testing = h.message({action:'TEST_PROXY',config:h.state.proxyConfig});
  await started.promise;
  const deleting = h.message({action:'CLEAR_PROXY_CONFIG',profileId:inactive.profileId});
  assert.equal((await h.message({action:'CHECK_BACKUP_SPACE',backup:h.Core.createBackup(h.state)})).success, true);
  release.resolve();
  assert.equal((await testing).success, true);
  assert.equal((await deleting).success, true);
  assert.equal(h.state.proxyEnabled, true);
});
test('A failed request or invalid trace leaves the active routing intact', async () => {
  const h = await createHarness({proxySites:['example.com','cloudflare.com']}), calls = h.calls.length;
  for (const fetch of [async()=>{throw Error('offline');}, async()=>({ok:true,text:async()=>'<html>login</html>'})]) {
    h.control.fetch = fetch;
    assert.equal((await h.message({action:'TEST_PROXY',config:h.state.proxyConfig})).success,false);
    assert.equal(h.calls.length,calls);
  }
});

test('A fresh worker recovers an interrupted diagnostic lease', async () => {
  const original = { mode: 'pac_script', pacScript: { data: 'old PAC', mandatory: true } };
  const h = await createHarness({}, { session: { proxyTestLease: { hadControl: true, value: original } }, effective: { levelOfControl: 'controlled_by_this_extension', value: { mode: 'pac_script', pacScript: { data: 'interrupted test' } } } });
  assert.deepEqual(h.calls[0].value, original); assert.ok(!h.session.proxyTestLease);
  assert.equal(evaluatePAC(h.effective.value.pacScript.data, 'example.com.'), 'PROXY saved.proxy:8080');
});
test('Losing control during a diagnostic cannot report success for the old route', async () => {
  const h = await createHarness({proxySites:['example.com','cloudflare.com']}), calls = h.calls.length;
  h.control.fetch = async () => {
    h.effective = {value:{mode:'direct'},levelOfControl:'controlled_by_other_extensions'};
    return {ok:true,text:async ()=>'ip=203.0.113.1'};
  };
  assert.equal((await h.message({action:'TEST_PROXY',config:h.state.proxyConfig})).code,'PROXY_CONTROL_BLOCKED');
  assert.equal(h.calls.length,calls);
});

test('Returning proxy control restores the saved credentials and status', async () => {
  const h = await createHarness();
  const original = structuredClone(h.effective);
  const challenge = { isProxy: true, requestId: 'route', url: 'https://example.com/', challenger: {host:'saved.proxy',port:8080} };
  h.effective = {value:{mode:'direct'},levelOfControl:'controlled_by_other_extensions'};
  h.chrome.proxy.settings.onChange.emit(h.effective); await settle();
  assert.equal(h.state.proxyStatus.state, 'error');
  assert.deepEqual(await h.auth(challenge), {});
  h.effective = original;
  h.chrome.proxy.settings.onChange.emit(original); await settle();
  assert.equal(h.state.proxyStatus.state, 'active');
  assert.equal((await h.auth(challenge)).authCredentials.username, 'saved');
});
test('Bulk edits preserve parallel additions and deletions', async () => {
  const h = await createHarness({proxySites:['keep.test','removed.test']});
  const baseSites = [...h.state.proxySites];
  await h.message({action:'ADD_SITE', domain:'popup.test'});
  await h.message({action:'REMOVE_SITE', domain:'removed.test'});
  const result = await h.message({action:'REPLACE_SITES', baseSites, sites:['removed.test','editor.test']});
  assert.deepEqual(result.sites, ['editor.test','popup.test']);
  assert.deepEqual(h.state.proxySites, result.sites);
});
test('Auto-detection skips private and closed tabs before persisting a domain', async () => {
  const h = await createHarness();
  const url = 'https://private.test/';
  for (const get of [async () => ({url, incognito:true}), async () => {throw new Error('Tab closed');}]) {
    h.chrome.tabs.get = get;
    h.chrome.webNavigation.onErrorOccurred.emit({frameId:0,tabId:9,error:'net::ERR_CONNECTION_RESET',url});
    await settle();
    assert.deepEqual(h.state.proxySites, ['example.com']);
    assert.deepEqual(h.reloads, []);
    assert.deepEqual(h.notifications, []);
  }
});
test('Testing an unsaved draft while disabled temporarily routes cloudflare.com and restores inherited routing even after a transient clear failure', async () => {
  for (const value of [{mode:'system'},{mode:'direct'},{mode:'auto_detect'},{mode:'fixed_servers'},{mode:'pac_script',pacScript:{url:'https://system.test/routes.pac'}}]) {
    const underlying = {value,levelOfControl:'controllable_by_this_extension'};
    const h = await createHarness({proxyEnabled:false},{underlying});
    let observedPac = '', leaseDuringFetch;
    h.control.fetch = async () => {
      observedPac = h.effective.value.pacScript?.data || '';
      leaseDuringFetch = structuredClone(h.session.proxyTestLease);
      return { ok: true, text: async () => 'ip=203.0.113.7\nloc=DE\n' };
    };
    h.control.failClear = 1;
    const result = await h.message({action:'TEST_PROXY',profileId:null,config:candidate});
    assert.equal(result.success, true);
    assert.equal(result.country, 'DE');
    assert.equal(evaluatePAC(observedPac, 'cloudflare.com'), 'PROXY candidate.proxy:3128');
    assert.equal(evaluatePAC(observedPac, 'example.com'), 'DIRECT');
    assert.equal(leaseDuringFetch.hadControl, false);
    assert.deepEqual(h.effective, underlying);
    assert.equal(h.session.proxyTestLease, undefined);
    assert.equal(h.state.proxyEnabled, false);
  }
});

test('A diagnostic cannot bypass another extension or a managed proxy policy', async () => {
  const h = await createHarness({proxyEnabled:false});
  h.effective={value:{mode:'fixed_servers',rules:{singleProxy:{host:'policy.proxy',port:8080}}},levelOfControl:'controlled_by_other_extensions'};
  const before=structuredClone(h.effective),calls=h.calls.length;
  const result=await h.message({action:'TEST_PROXY',config:candidate});
  assert.equal(result.code,'PROXY_CONTROL_BLOCKED'); assert.deepEqual(h.effective,before);
  assert.equal(h.calls.length,calls); assert.equal(h.state.proxyLastTest,undefined);
});
test('An invalid diagnostic configuration is rejected before any proxy mutation', async () => {
  const h = await createHarness({proxyEnabled:false});
  const calls=h.calls.length;
  assert.equal((await h.message({action:'TEST_PROXY',config:{...candidate,port:0}})).success,false);
  assert.equal(h.calls.length,calls); assert.equal(h.state.proxyLastTest,undefined);
});
test('Worker recovery of a system test releases its temporary override', async () => {
  const underlying={value:{mode:'system'},levelOfControl:'controllable_by_this_extension'};
  const h=await createHarness({proxyEnabled:false,proxyLastTest:{state:'pending',checkedAt:1}},{underlying,session:{proxyTestLease:{hadControl:false,value:{mode:'system'}}},effective:{levelOfControl:'controlled_by_this_extension',value:{mode:'pac_script',pacScript:{data:'temporary PAC'}}}});
  assert.deepEqual(h.effective,underlying); assert.ok(!h.session.proxyTestLease);
  assert.equal(h.state.proxyLastTest.state,'interrupted');
});
test('Disabling releases our override instead of forcing DIRECT', async () => {
  const h = await createHarness({}, { underlying: { value: { mode: 'system' }, levelOfControl: 'controllable_by_this_extension' } });
  assert.equal((await h.message({ action: 'SET_PROXY_ENABLED', enabled: false })).success, true);
  assert.equal(h.calls.at(-1).method, 'clear'); assert.equal(h.effective.value.mode, 'system');
});
test('Failed proxy application rolls back persisted configuration and routes', async () => {
  const h = await createHarness(), beforeConfig = structuredClone(h.state.proxyConfig), beforePolicy = structuredClone(h.effective.value);
  h.control.failSet = 1;
  assert.equal((await h.message({ action: 'SAVE_PROXY_CONFIG', config: candidate })).success, false);
  await settle(); assert.deepEqual(h.state.proxyConfig, beforeConfig); assert.deepEqual(h.effective.value, beforePolicy);
  assert.equal(h.state.proxyStatus.state, 'active');
  assert.notEqual(h.badges.at(-1), '!');
});
test('A failed browser write leaves the existing PAC active without rewriting it', async () => {
  const h = await createHarness();
  const calls = h.calls.length;
  h.control.failSet = 2;
  const result = await h.message({action:'SAVE_PROXY_CONFIG',config:candidate});
  assert.equal(result.error, 'set failed');
  assert.equal(h.calls.length, calls + 1);
  assert.equal(h.state.proxyStatus.state, 'active');
});
test('A verification failure after changing the PAC is recovered even if the first rollback write fails', async () => {
  const h = await createHarness(), original = structuredClone(h.effective);
  const set = h.chrome.proxy.settings.set, get = h.chrome.proxy.settings.get;
  let failRead = false;
  h.chrome.proxy.settings.set = (details, callback) => set(details, () => {
    if (details.value.pacScript.data.includes('candidate.proxy:3128')) {
      failRead = true;
      h.control.failSet = 1;
    }
    callback();
  });
  h.chrome.proxy.settings.get = (details, callback) => {
    if (!failRead) return get(details, callback);
    failRead = false;
    h.chrome.runtime.lastError = {message:'verification failed'};
    callback();
    h.chrome.runtime.lastError = null;
  };
  assert.equal((await h.message({action:'SAVE_PROXY_CONFIG',config:candidate})).error, 'verification failed');
  await settle();
  assert.equal(h.state.proxyConfig.host, 'saved.proxy');
  assert.deepEqual(h.effective, original);
  assert.equal(h.state.proxyStatus.state, 'active');
});
test('Closing a tab before its automatic retry leaves routing active', async () => {
  const h = await createHarness();
  h.chrome.tabs.reload = async () => {throw new Error('Tab closed');};
  h.chrome.webNavigation.onErrorOccurred.emit({frameId:0,tabId:9,error:'net::ERR_CONNECTION_RESET',url:'https://new.example/'});
  await settle();
  assert.ok(h.state.proxySites.includes('new.example'));
  assert.equal(h.state.proxyStatus.state, 'active');
  assert.deepEqual(h.notifications, []);
});
test('Storage failure does not report success or change routes', async () => {
  const h = await createHarness(), before = structuredClone(h.effective.value); h.control.failStorage = true;
  assert.equal((await h.message({ action: 'ADD_SITE', domain: 'new.test' })).success, false);
  assert.deepEqual(h.effective.value, before); assert.ok(!h.state.proxySites.includes('new.test'));
  assert.equal(h.state.proxyStatus.state, 'active');
});
test('Reporting a storage failure cannot mask it with a second rejection', async () => {
  const h = await createHarness(); h.control.failStorage = true; h.control.failStatus = true;
  const result = await h.message({ action: 'ADD_SITE', domain: 'new.test' });
  assert.equal(result.success, false); assert.equal(result.error, 'storage failed');
  // The caller gets the write error, while the badge describes the verified, unchanged route.
  assert.deepEqual(h.state.proxySites, ['example.com']);
  assert.equal(evaluatePAC(h.effective.value.pacScript.data, 'new.test'), 'DIRECT');
  assert.equal(h.session.routingStatusFallback.state, 'active');
  assert.equal(h.badges.at(-1), '1');
});
test('Disabling releases the proxy and clears a stale active status even if status writes fail', async () => {
  const h = await createHarness();
  assert.equal(h.state.proxyStatus.state, 'active');
  h.control.failStatus = true;
  assert.ok((await h.message({ action: 'SET_PROXY_ENABLED', enabled: false })).success);
  await settle();
  assert.equal(h.effective.value.mode, 'direct');
  assert.equal(h.state.proxyEnabled, false);
  assert.equal(h.state.proxyStatus, undefined);
  assert.equal(h.badges.at(-1), '');
  // Also cover a failed cleanup or a popup opened with an older cached status.
  h.state.proxyStatus = { state: 'active' };
  assert.ok((await h.message({ action: 'SET_BADGE_DISPLAY', display: 'count' })).success);
  assert.equal(h.badges.at(-1), '');
});
test('Disabling remains available with corrupted legacy configuration', async () => {
  const h = await createHarness({ proxyConfig: { type: 'unknown' }, proxySites: 'corrupted' });
  assert.equal((await h.message({ action:'SET_PROXY_ENABLED',enabled:false })).success, true);
  assert.equal(h.state.proxyEnabled, false); assert.equal(h.calls.at(-1).method, 'clear');
});
test('Another extension or policy cannot be falsely reported active', async () => {
  const h = await createHarness({}, { effective: { value: { mode: 'system' }, levelOfControl: 'not_controllable' } });
  assert.equal(h.state.proxyStatus.state, 'error'); assert.ok(!h.calls.some(c => c.method === 'set'));
});
test('Bulk list and Boolean message types are validated before storage changes', async () => {
  const h = await createHarness();
  for (const payload of [{ action: 'REPLACE_SITES', sites: 'bad' }, { action: 'REPLACE_SITES', sites: ['good.test', 'bad'] }, { action: 'SET_PROXY_ENABLED', enabled: 'false' }]) assert.equal((await h.message(payload)).success, false);
  assert.deepEqual(h.state.proxySites, ['example.com']); assert.equal(h.state.proxyEnabled, true);
});
test('Inherited method names and foreign senders cannot enter handlers', async () => {
  const h = await createHarness(); assert.equal((await h.message({ action: 'toString' })).success, false);
  assert.equal(await h.message({ action: 'CLEAR_PROXY_CONFIG' }, { id: 'other' }), undefined); assert.ok(h.state.proxyConfig);
});
test('Auth only serves proxy endpoint and stops rejected credentials per request', async () => {
  const h = await createHarness();
  const details = { isProxy: true, requestId: 'a', url: 'https://example.com/', challenger: { host: 'saved.proxy', port: 8080 } };
  assert.deepEqual(await h.auth({ ...details, isProxy: false }), {});
  assert.deepEqual(await h.auth({ ...details, challenger: { host: 'other.proxy', port: 8080 } }), {});
  assert.equal((await h.auth(details)).authCredentials.username, 'saved');
  assert.deepEqual(await h.auth(details), { cancel: true });
  h.chrome.webRequest.onCompleted.emit({ requestId: 'a' }); assert.equal((await h.auth(details)).authCredentials.username, 'saved');
});
test('An unsaved draft, changed password, or missing route tests via isolated credentials while preserving regular routes and auth', async () => {
  const h = await createHarness({proxySites:['example.com','cloudflare.com']});
  const savedPac = h.effective.value.pacScript.data;
  const changedPassword = { ...h.state.proxyConfig, password: 'changed' };
  for (const [draft, expectedHost, expectedPort, expectedPass] of [
    [candidate, 'candidate.proxy', 3128, 'new'],
    [changedPassword, 'saved.proxy', 8080, 'changed']
  ]) {
    const gate = deferred(), started = deferred();
    h.control.fetch = async () => { started.resolve(); await gate.promise; return { ok: true, text: async () => 'ip=203.0.113.7\nloc=NL\n' }; };
    const testing = h.message({ action: 'TEST_PROXY', profileId: null, config: draft });
    await started.promise;
    const diagnosticPac = h.effective.value.pacScript.data;
    assert.equal(evaluatePAC(diagnosticPac, 'cloudflare.com'), `PROXY ${expectedHost}:${expectedPort}`);
    assert.equal(evaluatePAC(diagnosticPac, 'www.cloudflare.com'), 'PROXY saved.proxy:8080');
    assert.equal(evaluatePAC(diagnosticPac, 'example.com'), 'PROXY saved.proxy:8080');
    assert.equal((await h.auth({ isProxy: true, requestId: 'tab-' + expectedPort, url: 'https://example.com/', challenger: { host: 'saved.proxy', port: 8080 } })).authCredentials.password, 'secret');
    assert.deepEqual(await h.auth({ isProxy: true, requestId: 'tab-draft-' + expectedPort, url: 'https://cloudflare.com/', challenger: { host: 'candidate.proxy', port: 3128 } }), {});
    const diagAuth = await h.auth({ isProxy: true, requestId: 'diag-' + expectedPort, url: 'https://cloudflare.com/cdn-cgi/trace', initiator: 'chrome-extension://' + h.chrome.runtime.id, challenger: { host: expectedHost, port: expectedPort } });
    assert.equal(diagAuth.authCredentials.password, expectedPass);
    gate.resolve();
    const result = await testing;
    assert.equal(result.success, true);
    assert.equal(result.country, 'NL');
    assert.equal(result.authUnverified, undefined);
    assert.equal(h.effective.value.pacScript.data, savedPac);
    assert.equal(h.session.proxyTestLease, undefined);
  }
  await h.message({ action: 'REMOVE_SITE', domain: 'cloudflare.com' });
  const withoutCloudflare = await h.message({ action: 'TEST_PROXY', config: h.state.proxyConfig });
  assert.equal(withoutCloudflare.success, true);
  assert.equal(evaluatePAC(h.effective.value.pacScript.data, 'cloudflare.com'), 'DIRECT');
  assert.equal(evaluatePAC(h.effective.value.pacScript.data, 'example.com'), 'PROXY saved.proxy:8080');
});

test('Migrated, added, and edited profiles can be selected without changing other saved profiles', async () => {
  const h = await createHarness();
  const originalId = h.state.activeProxyId;
  const original = structuredClone(h.state.proxyConfig);
  assert.deepEqual(h.state.proxyProfiles, [{ id: originalId, name: '', config: original }]);
  const before = h.calls.length;
  const [first, second] = await Promise.all([
    h.message({ action: 'SAVE_PROXY_CONFIG', profileId: null, name: ' Berlin ', config: candidate }),
    h.message({ action: 'SAVE_PROXY_CONFIG', profileId: null, config: { type: 'socks5', host: '127.0.0.1', port: 1080 } })
  ]);
  assert.equal(h.calls.length, before);
  assert.equal(h.state.proxyProfiles.length, 3);
  assert.equal(h.state.proxyProfiles.find(profile => profile.id === first.profileId).name, 'Berlin');
  assert.equal(h.state.proxyProfiles.find(profile => profile.id === second.profileId).name, '');
  assert.deepEqual(h.state.proxyConfig, original);
  assert.equal((await h.message({ action: 'ACTIVATE_PROXY_PROFILE', profileId: first.profileId })).success, true);
  assert.equal(evaluatePAC(h.effective.value.pacScript.data, 'example.com'), 'PROXY candidate.proxy:3128');
  assert.equal((await h.message({ action: 'CLEAR_PROXY_CONFIG', profileId: second.profileId })).success, true);
  assert.equal(h.state.proxyEnabled, true);
  assert.equal((await h.message({ action: 'CLEAR_PROXY_CONFIG', profileId: first.profileId })).success, true);
  assert.deepEqual(h.state.proxyProfiles, [{ id: originalId, name: '', config: original }]);
  assert.equal(h.state.proxyEnabled, false);
  assert.equal(h.state.proxyConfig, null);
  assert.equal(h.effective.value.mode, 'direct');
});
test('Parallel profile edits merge name and connection updates and reject competing connection changes', async () => {
  const h = await createHarness();
  const baseProfile = structuredClone(h.state.proxyProfiles[0]);
  const update = ({name = baseProfile.name, config = baseProfile.config}) =>
    h.message({action:'SAVE_PROXY_CONFIG',profileId:baseProfile.id,baseProfile,name,config});

  assert.equal((await update({config:candidate})).success, true);
  assert.equal((await update({name:'Renamed in another tab'})).success, true);
  assert.equal(h.state.proxyProfiles[0].name, 'Renamed in another tab');
  assert.deepEqual(h.state.proxyConfig, candidate);
  assert.equal((await update({config:{...baseProfile.config,password:'changed'}})).code, 'PROXY_PROFILE_CONFLICT');
  assert.equal((await update({name:'Conflicting name'})).code, 'PROXY_PROFILE_CONFLICT');
  assert.equal((await update({config:candidate})).success, true);
  assert.equal(h.state.proxyProfiles[0].name, 'Renamed in another tab');
  assert.deepEqual(h.state.proxyConfig, candidate);
});
test('A failed active profile update restores the profile list, selected server, and PAC', async () => {
  const h = await createHarness();
  const before = structuredClone(h.state.proxyProfiles), pac = h.effective.value.pacScript.data;
  h.control.failSet = 1;
  const result = await h.message({ action: 'SAVE_PROXY_CONFIG', profileId: h.state.activeProxyId, name: 'renamed', config: candidate });
  assert.equal(result.success, false);
  assert.deepEqual(h.state.proxyProfiles, before);
  assert.deepEqual(h.state.proxyConfig, before[0].config);
  assert.equal(h.effective.value.pacScript.data, pac);
  const stale = await h.message({ action: 'SAVE_PROXY_CONFIG', profileId: 'removed', name: 'stale', config: candidate });
  assert.equal(stale.code, 'PROXY_PROFILE_MISSING');
  assert.deepEqual(h.state.proxyProfiles, before);
});
test('Automatic retry waits for the test and checks the original tab URL', async () => {
  const h = await createHarness({proxySites:['example.com','cloudflare.com']}), gate = deferred(), started = deferred();
  h.control.fetch = async () => { started.resolve(); await gate.promise; return { ok: true, text: async () => 'ip=1.2.3.4\n' }; };
  const testing = h.message({ action: 'TEST_PROXY', config: h.state.proxyConfig }); await started.promise;
  h.chrome.webNavigation.onErrorOccurred.emit({ frameId: 0, tabId: 9, error: 'net::ERR_CONNECTION_RESET', url: 'https://new.example/' });
  await settle(); assert.deepEqual(h.reloads, []); gate.resolve(); await testing; await settle();
  assert.deepEqual(h.reloads, [9]); assert.equal(evaluatePAC(h.effective.value.pacScript.data, 'new.example'), 'PROXY saved.proxy:8080');
});
test('Automatic detection never reloads a tab that has navigated elsewhere', async () => {
  const h = await createHarness({}, { tabURL: 'https://unrelated.example/' });
  h.chrome.webNavigation.onErrorOccurred.emit({ frameId: 0, tabId: 9, error: 'net::ERR_CONNECTION_RESET', url: 'https://new.example/' });
  await settle(); assert.deepEqual(h.reloads, []); assert.deepEqual(h.notifications, []);
});
test('Covered subdomains and common private destinations are not auto-added', async () => {
  const h = await createHarness();
  for (const host of ['sub.example.com.', '10.0.0.1', '192.168.1.1', 'device.local']) h.chrome.webNavigation.onErrorOccurred.emit({ frameId: 0, tabId: 1, error: 'net::ERR_CONNECTION_RESET', url: 'https://' + host + '/' });
  await settle(); assert.deepEqual(h.state.proxySites, ['example.com']);
});
test('Automatic rules exclude public suffixes and the home network, while accepting registrable names', async () => {
  const h = await createHarness();
  async function failNavigation(host) {
    const url = 'https://' + host + '/';
    h.chrome.tabs.get = async () => ({ url, incognito: false });
    h.chrome.webNavigation.onErrorOccurred.emit({ frameId: 0, tabId: 9, error: 'net::ERR_CONNECTION_REFUSED', url });
    await settle();
  }
  for (const host of ['www.co.uk', 'github.io', 'ward.kawasaki.jp', 'home.arpa', 'router.home.arpa.', 'www.home.arpa',
    '10.0.0.1', '192.168.1.1', '172.16.0.1', '172.31.255.255']) {
    await failNavigation(host);
  }
  assert.deepEqual(h.state.proxySites, ['example.com']);
  assert.deepEqual(h.reloads, []);
  const allowed = ['shop.co.uk', 'my-site.github.io', 'city.kawasaki.jp', '10.docs.example', '192.168.docs.example',
    '172.16.docs.example', '172.31.docs.example', '172.15.0.1', '172.32.0.1'];
  for (const host of allowed) await failNavigation(host);
  assert.deepEqual(h.state.proxySites, ['example.com', ...allowed]);
  assert.equal(h.reloads.length, allowed.length);
});
test('Startup removes obsolete direct-only rules while preserving the active route and count', async () => {
  const h = await createHarness({ proxySites: ['127.0.0.1', 'app.localhost', 'example.com'] });
  assert.deepEqual(h.state.proxySites, ['example.com']);
  assert.equal(h.state.proxyStatus.state, 'active');
  assert.equal(h.badges.at(-1), '1');
  for (const action of [{ action: 'ADD_SITE', domain: '127.1' }, { action: 'REPLACE_SITES', sites: ['0.0.0.0'] }]) {
    assert.match((await h.message(action)).error, /directly/);
  }
  assert.deepEqual(h.state.proxySites, ['example.com']);
  const empty = await createHarness({ proxySites: ['169.254.0.1'] });
  assert.equal(empty.state.proxyStatus.state, 'empty');
});

test('A failed status write keeps the verified route visible until local storage recovers', async () => {
  const h = await createHarness({ proxySites: [] });
  assert.equal(h.state.proxyStatus.state, 'empty');
  h.control.failStatus = true;
  assert.ok((await h.message({ action: 'ADD_SITE', domain: 'example.org' })).success);
  await settle();
  assert.equal(evaluatePAC(h.effective.value.pacScript.data, 'example.org'), 'PROXY saved.proxy:8080');
  assert.equal(h.session.routingStatusFallback.state, 'active');
  assert.equal(h.state.proxyStatus, undefined);
  assert.equal(h.badges.at(-1), '1');
  await h.message({ action: 'SET_BADGE_DISPLAY', display: 'count' });
  assert.equal(h.badges.at(-1), '1');
  h.control.failStatus = false;
  await h.message({ action: 'REPLACE_SITES', sites: [] });
  assert.equal(h.session.routingStatusFallback, undefined);
  assert.equal(h.state.proxyStatus.state, 'empty');
  assert.equal(h.badges.at(-1), '0');
});
