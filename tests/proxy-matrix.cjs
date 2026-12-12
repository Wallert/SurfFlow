/* Real extension + loopback HTTP(S)/SOCKS fixtures, including lifecycle failures. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createFixtures } = require('./proxy-fixtures.cjs');
const { launchExtension } = require('./browser-extension.cjs');

async function main() {
  const fixture = await createFixtures();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'surfflow-matrix-'));
  const args = ['--ignore-certificate-errors-spki-list=' + fixture.spki, '--host-resolver-rules=MAP protected.test 127.0.0.1,MAP cloudflare.com 127.0.0.1,MAP www.cloudflare.com 127.0.0.1,MAP private-review.invalid ~NOTFOUND'];
  let app, checks = 0, nonce = 0;
  const evidence = [], errors = [];
  function verify(value, name) { assert.ok(value, name); checks++; evidence.push(name); console.log('PASS ' + name); }
  async function configure(type) {
    verify((await app.send({ action: 'SAVE_PROXY_CONFIG', config: fixture.config(type) })).success, type + ': configuration saved');
    verify((await app.send({ action: 'REPLACE_SITES', sites: ['protected.test', 'cloudflare.com'] })).success, type + ': domain saved');
    verify((await app.send({ action: 'SET_PROXY_ENABLED', enabled: true })).success, type + ': PAC applied');
    await app.page.evaluate(() => chrome.storage.local.set({ autoDetect: false }));
  }
  async function navigate() {
    const page = await app.context.newPage();
    try { await page.goto('http://protected.test:' + fixture.directPort + '/request-' + (++nonce), { waitUntil:'domcontentloaded',timeout:10000 }); return await page.title(); }
    finally { await page.close(); }
  }
  async function stopWorker() {
    const session = await app.context.newCDPSession(app.page), versions = new Map();
    session.on('ServiceWorker.workerVersionUpdated', data => { for(const version of data.versions) versions.set(version.versionId,version); });
    await session.send('ServiceWorker.enable');
    const deadline = Date.now()+3000;
    while(![...versions.values()].some(version=>version.scriptURL===app.worker.url()) && Date.now()<deadline) await new Promise(resolve=>setTimeout(resolve,25));
    const version=[...versions.values()].find(version=>version.scriptURL===app.worker.url() && version.runningStatus==='running');
    assert.ok(version, 'Extension worker version exists');
    await session.send('ServiceWorker.stopWorker', { versionId: version.versionId });
    const stoppedDeadline=Date.now()+3000;
    while(versions.get(version.versionId)?.runningStatus!=='stopped' && Date.now()<stoppedDeadline) await new Promise(resolve=>setTimeout(resolve,25));
    console.log('Worker state: '+versions.get(version.versionId)?.runningStatus);
    assert.equal(versions.get(version.versionId)?.runningStatus,'stopped','Worker really stopped');
    await session.detach();
  }
  async function wakeWorker() {
    const wake = app.context.waitForEvent('serviceworker',{timeout:3000}).catch(()=>null);
    const reply = app.send({ action: 'ADD_SITE', domain: 'protected.test' });
    app.worker = await wake || app.context.serviceWorkers().find(worker=>worker.url().endsWith('/background.js'));
    await reply; await app.worker.evaluate(() => ready);
  }
  try {
    console.log('Launching isolated browser: ' + profile);
    app = await launchExtension(profile, args);
    console.log('Extension initialized');
    app.worker.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    app.page.on('pageerror',error=>errors.push(error.message));
    const freshPolicy=await app.page.evaluate(()=>new Promise(resolve=>chrome.proxy.settings.get({incognito:false},resolve)));
    verify(freshPolicy.value.mode==='system','Fresh Chromium profile reproduces the system-mode scenario');
    const freshSettings=await app.page.evaluate(()=>chrome.storage.local.get(['proxyEnabled','proxySites','proxyConfig']));
    const draft=fixture.config('http');
    await app.page.locator('.proxy-profile-button').first().click();
    await app.page.locator('#proxy-type').selectOption('http');
    await app.page.locator('#proxy-host').fill(draft.host); await app.page.locator('#proxy-port').fill(String(draft.port));
    await app.page.locator('.accordion-header').click();
    await app.page.locator('#proxy-username').fill(draft.username); await app.page.locator('#proxy-password').fill(draft.password);
    await app.page.locator('#btn-test-connection').click();
    await app.page.locator('#last-test.is-success').waitFor({state:'visible'});
    verify((await app.page.locator('#last-test').innerText()).includes('Німеччина'), 'Unsaved draft test succeeds while disabled and reports exit country');
    verify(JSON.stringify(await app.page.evaluate(()=>chrome.storage.local.get(['proxyEnabled','proxySites','proxyConfig'])))===JSON.stringify(freshSettings),'Draft test leaves saved config, empty sites and disabled state unchanged');
    verify(JSON.stringify(await app.page.evaluate(()=>new Promise(resolve=>chrome.proxy.settings.get({incognito:false},resolve))))===JSON.stringify(freshPolicy),'System routing is restored after a draft test');
    verify(fixture.traceStarted===1,'Draft test sent one trace request through the candidate proxy');
    // Discard the unsaved draft before exercising saved profiles.
    await app.page.reload();
    for (const type of ['http', 'https', 'socks5', 'socks4']) {
      await configure(type);
      verify(await navigate() === 'proxied-origin', type + ': actual navigation reached the proxy');
      verify(fixture.connections.some(item => item.route === type), type + ': wire handshake observed');
      const before = await app.page.evaluate(() => new Promise(resolve => chrome.proxy.settings.get({incognito:false},resolve)));
      const result = await app.send({ action: 'TEST_PROXY', config: fixture.config(type) });
      verify(result.success, type + ': diagnostic HTTPS request succeeded: ' + (result.error || ''));
      const after = await app.page.evaluate(() => new Promise(resolve => chrome.proxy.settings.get({incognito:false},resolve)));
      verify(JSON.stringify(before.value) === JSON.stringify(after.value), type + ': diagnostic restored the saved policy');
    }
    verify(fixture.connections.some(item => item.route === 'socks5' && item.host === 'protected.test'), 'SOCKS5 sends the destination domain to the proxy');
    verify(!fixture.requests.some(item => item.route === 'direct-origin'), 'No protected navigation reached the direct-origin trap');

    await configure('http');
    const { activeProxyId } = await app.page.evaluate(() => chrome.storage.local.get('activeProxyId'));
    const duplicate = await app.send({action:'SAVE_PROXY_CONFIG', profileId:null, name:'Same endpoint', config:fixture.config('http')});
    const duplicateRow = app.page.locator('.proxy-profile-item').filter({hasText:'Same endpoint'});
    const traceBeforeDuplicate = fixture.traceStarted;
    await duplicateRow.locator('[data-proxy-action="test"]').click();
    await duplicateRow.locator('.proxy-profile-result').filter({hasText:'Німеччина'}).waitFor({state:'visible'});
    verify(fixture.traceStarted === traceBeforeDuplicate + 1, 'An inactive row tests cleanly and reports exit country');
    await duplicateRow.locator('[data-proxy-action="edit"]').click();
    assert.equal(await app.page.locator('#proxy-name').inputValue(), 'Same endpoint');
    await app.page.locator('#btn-test-connection').click();
    await app.page.locator('#last-test.is-success').waitFor({state:'visible'});
    verify(fixture.traceStarted === traceBeforeDuplicate + 2, 'The inactive profile also tests cleanly in the editor');
    await app.page.locator('#btn-close-proxy').click();
    assert.ok((await app.send({action:'CLEAR_PROXY_CONFIG', profileId:duplicate.profileId})).success);
    const alternate = await app.send({action:'SAVE_PROXY_CONFIG', profileId:null, name:'SOCKS test', config:fixture.config('socks5')});
    verify(alternate.success && alternate.profileId !== activeProxyId, 'A second proxy can be saved with a name');
    const alternateRow = app.page.locator('.proxy-profile-item').filter({hasText:'SOCKS test'});
    await alternateRow.locator('[data-proxy-action="test"]').click();
    const rowResult = alternateRow.locator('.proxy-profile-result');
    await rowResult.filter({hasText:'Німеччина'}).waitFor({state:'visible'});
    verify((await rowResult.innerText()).includes('Німеччина'), 'Inactive SOCKS proxy can be tested before activating');

    verify((await app.send({action:'ACTIVATE_PROXY_PROFILE', profileId:alternate.profileId})).success, 'Selecting the second saved proxy applies it');
    await alternateRow.locator('[data-proxy-action="test"]').click();
    await rowResult.filter({hasText:'Німеччина'}).waitFor({state:'visible'});
    verify((await rowResult.innerText()).includes('Німеччина'), 'Active profile reports exit country through its saved route');
    const beforeSwitch = fixture.connections.length;
    verify(await navigate() === 'proxied-origin' && fixture.connections.slice(beforeSwitch).some(item => item.route === 'socks5'), 'A real browser request uses the newly active proxy');
    verify((await app.send({action:'ACTIVATE_PROXY_PROFILE', profileId:activeProxyId})).success, 'The previous proxy is still saved and can be reactivated');
    await fixture.stopProxy('http');
    const directBefore = fixture.requests.filter(item => item.route === 'direct-origin').length;
    let failure = false;
    try { await navigate(); } catch { failure = true; }
    verify(failure, 'A broken proxy produces a navigation failure');
    verify(fixture.requests.filter(item => item.route === 'direct-origin').length === directBefore, 'A broken proxy cannot fall back to a direct connection');
    await fixture.restartProxy('http'); await configure('http');
    await stopWorker(); await wakeWorker();
    verify(await navigate() === 'proxied-origin', 'Stopped worker recovers authenticated routing');

    const before = await app.page.evaluate(() => new Promise(resolve => chrome.proxy.settings.get({incognito:false},resolve)));
    fixture.holdTrace(true); const started = fixture.traceStarted;
    const interrupted = app.send({action:'TEST_PROXY',config:fixture.config('http')}).catch(() => null);
    await app.page.waitForFunction(() => chrome.storage.local.get('proxyLastTest').then(data => data.proxyLastTest?.state === 'pending'));
    const deadline = Date.now() + 5000;
    while (fixture.traceStarted === started && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 25));
    assert.ok(fixture.traceStarted > started, 'Diagnostic reached the held HTTPS fixture');
    verify(await navigate() === 'proxied-origin', 'Diagnostic leaves protected routes in place while pending');
    await stopWorker(); await interrupted; await wakeWorker(); fixture.holdTrace(false);
    const recovered = await app.page.evaluate(() => new Promise(resolve => chrome.proxy.settings.get({incognito:false},resolve)));
    verify(JSON.stringify(recovered.value) === JSON.stringify(before.value), 'Worker interruption restores the exact saved PAC');
    verify(await app.page.evaluate(() => chrome.storage.session.get('proxyTestLease').then(data => !data.proxyTestLease)), 'Diagnostic never creates a routing lease');
    verify(await navigate() === 'proxied-origin', 'Authenticated route works after interrupted diagnostic recovery');

    const backup = await app.page.evaluate(()=>chrome.storage.local.get(null).then(data=>SurfFlowCore.createBackup(data)));
    for (const mutation of [
      {action:'SET_PROXY_ENABLED',enabled:false},
      {action:'RESTORE_BACKUP',backup},
      {action:'CLEAR_PROXY_CONFIG',profileId:backup.settings.activeProxyId}
    ]) {
      fixture.holdTrace(true);
      const startedBeforeDisable = fixture.traceStarted;
      const cancelled = app.send({action:'TEST_PROXY',config:fixture.config('http')});
      const cancelDeadline = Date.now() + 4000;
      while (fixture.traceStarted === startedBeforeDisable && Date.now() < cancelDeadline) await new Promise(resolve => setTimeout(resolve, 25));
      assert.ok(fixture.traceStarted > startedBeforeDisable,'Diagnostic reached the held fixture before disable');
      const disableStarted = Date.now();
      verify((await app.send(mutation)).success && Date.now() - disableStarted < 2500, mutation.action + ' completes while the trace response is held');
      verify((await cancelled).error?.includes('Test interrupted'), mutation.action + ' interrupts the actual diagnostic fetch');
      const afterDisable = await app.page.evaluate(()=>chrome.storage.local.get(['proxyLastTest','proxyStatus']));
      verify(afterDisable.proxyLastTest.state==='interrupted' && afterDisable.proxyStatus.state==='disabled', mutation.action + ' records interruption and disabled routing separately');
      fixture.holdTrace(false);
      if (mutation.action === 'RESTORE_BACKUP') {
        assert.equal((await app.send({action:'SAVE_PROXY_CONFIG',config:fixture.config('http')})).success,true);
      } else if (mutation.action === 'CLEAR_PROXY_CONFIG') {
        assert.equal((await app.send({action:'SAVE_PROXY_CONFIG',profileId:null,config:fixture.config('http')})).success,true);
      }
      assert.equal((await app.send({action:'SET_PROXY_ENABLED',enabled:true})).success,true);
    }

    fixture.holdTrace(true);
    const crashTest = app.send({action:'TEST_PROXY',config:fixture.config('http')}).catch(()=>null);
    await app.page.waitForFunction(() => chrome.storage.local.get('proxyLastTest').then(data => data.proxyLastTest?.state === 'pending'));
    const commandLine=(await app.browserSession.send('Browser.getBrowserCommandLine')).arguments;
    const dataDir=commandLine.find(arg=>arg.startsWith('--user-data-dir='))?.slice('--user-data-dir='.length);
    assert.equal(path.resolve(dataDir || ''),path.resolve(profile),'Only this test profile may be crashed');
    const processInfo=(await app.browserSession.send('SystemInfo.getProcessInfo')).processInfo.find(info=>info.type==='browser');
    assert.ok(processInfo && Number.isInteger(processInfo.id),'Isolated browser PID exists');
    const crashed=app.context.waitForEvent('close');
    process.kill(processInfo.id,'SIGKILL');
    await crashed;
    await Promise.race([crashTest,new Promise(resolve=>setTimeout(resolve,1000))]);
    fixture.holdTrace(false); app=await launchExtension(profile,args);
    verify(await navigate()==='proxied-origin','Browser crash during diagnostic preserves saved protected routing after restart');
    verify((await app.page.evaluate(()=>chrome.storage.local.get('proxyLastTest'))).proxyLastTest.state==='interrupted','Browser crash marks the unfinished test as interrupted');

    const privateContext=await app.context.browser().newContext();
    try{
      const privatePage=await privateContext.newPage();
      await privatePage.goto('http://protected.test:'+fixture.directPort+'/private-'+(++nonce),{waitUntil:'domcontentloaded',timeout:10000});
      verify(await privatePage.title()==='proxied-origin','Incognito with explicit extension permission uses the authenticated protected route');
      await app.page.evaluate(()=>chrome.storage.local.set({autoDetect:true}));
      await app.worker.evaluate(()=>{
        self.privateNavigationObserved = false;
        function observe(event) {
          if (!event.url.includes('private-review.invalid')) return;
          chrome.webNavigation.onErrorOccurred.removeListener(observe);
          enqueue(()=>{self.privateNavigationObserved = true;});
        }
        chrome.webNavigation.onErrorOccurred.addListener(observe);
      });
      await assert.rejects(privatePage.goto('http://private-review.invalid/', {timeout:10000}), /ERR_NAME_NOT_RESOLVED/);
      const privateDeadline = Date.now()+3000;
      while (!(await app.worker.evaluate(()=>self.privateNavigationObserved)) && Date.now()<privateDeadline) await new Promise(resolve=>setTimeout(resolve,25));
      verify(await app.worker.evaluate(()=>self.privateNavigationObserved), 'Worker processed the failed private navigation');
      verify(!(await app.page.evaluate(()=>chrome.storage.local.get('proxySites'))).proxySites.includes('private-review.invalid'), 'Auto-detection leaves private navigation out of the regular site list');
    }finally{await privateContext.close();}

    await app.context.close(); app = await launchExtension(profile, args);
    const { proxyProfiles } = await app.page.evaluate(() => chrome.storage.local.get('proxyProfiles'));
    verify(proxyProfiles.some(item => item.id === alternate.profileId && item.name === 'SOCKS test'), 'The extra proxy and its name survive a browser restart');
    verify(await navigate() === 'proxied-origin', 'Browser restart preserves authenticated routing');
    verify((await app.page.evaluate(() => chrome.storage.local.get('proxyStatus'))).proxyStatus.state === 'active', 'Browser restart publishes the effective active status');
    verify((await app.send({action:'SET_PROXY_ENABLED',enabled:false})).success, 'Disable succeeds after lifecycle tests');
    const released = await app.page.evaluate(() => new Promise(resolve => chrome.proxy.settings.get({incognito:false},resolve)));
    verify(released.levelOfControl !== 'controlled_by_this_extension', 'Disable releases the extension override');
    await app.context.close(); app=await launchExtension(profile,args.filter(arg=>!arg.startsWith('--ignore-certificate-errors-spki-list=')));
    await configure('https');
    const directRequests=fixture.requests.filter(item=>item.route==='direct-origin').length;
    let badTLS=false; try{await navigate();}catch{badTLS=true;}
    verify(badTLS,'An untrusted HTTPS proxy certificate is rejected');
    verify(fixture.requests.filter(item=>item.route==='direct-origin').length===directRequests,'An untrusted proxy certificate cannot cause DIRECT fallback');
    verify((await app.send({action:'SET_PROXY_ENABLED',enabled:false})).success,'Override can be released after TLS rejection');
    verify(errors.length === 0, 'No extension worker console errors');
    const result = { version:await app.worker.evaluate(()=>chrome.runtime.getManifest().version), browser: process.env.EXTENSION_BROWSER || 'chromium', checks, passed:checks, evidence, connections:fixture.connections, errors, tls:'Ephemeral self-signed fixture trusted only by its SPKI in this isolated browser', tor:'Not tested; fixtures exercise SOCKS protocol only' };
    if (process.env.MATRIX_REPORT) fs.writeFileSync(process.env.MATRIX_REPORT, JSON.stringify(result,null,2)+'\n');
    console.log(JSON.stringify({checks,passed:checks,errors,report:process.env.MATRIX_REPORT || null},null,2));
  } finally {
    console.log('Closing matrix fixtures');
    if (app) await app.context.close(); await fixture.close();
    if (path.dirname(profile) !== path.resolve(os.tmpdir()) || !path.basename(profile).startsWith('surfflow-matrix-')) throw new Error('Unexpected matrix profile');
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:10,retryDelay:100});
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
