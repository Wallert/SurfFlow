/* Optional integration test in a dedicated Edge/Chromium profile.
   Uses a loopback HTTP proxy fixture. Never touches the user's browser profile. */
const { launchExtension } = require('./browser-extension.cjs');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
async function main() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'surfflow-integration-'));
  const site = 'protected.test';
  const requests = [], errors = [];
  const credentials = Buffer.from('fixture-user:pa:ss@100%').toString('base64');
  const proxy = http.createServer((req, res) => {
    const authenticated = req.headers['proxy-authorization'] === 'Basic ' + credentials;
    requests.push({ url: req.url, authenticated });
    if (!authenticated) { res.writeHead(407, { 'Proxy-Authenticate': 'Basic realm="SurfFlow fixture"' }); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
    res.end('<!doctype html><title>SurfFlow proxy fixture</title><h1>Proxied fixture</h1>');
  });
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
  let context, checks = 0;
  const verify = (value, message) => { assert.ok(value, message); checks++; };
  try {
    const app = await launchExtension(profile, ['--host-resolver-rules=MAP protected.test 127.0.0.1,MAP protected.test. 127.0.0.1']); context = app.context;
    const worker = app.worker;
    worker.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    await worker.evaluate(() => ready);
    const initial = await worker.evaluate(() => chrome.storage.local.get(['proxyEnabled','proxyConfig','proxyStatus']));
    verify(initial.proxyEnabled === false && initial.proxyStatus.state === 'disabled', 'Fresh extension initializes disabled');
    verify(initial.proxyConfig.host === '127.0.0.1', 'Defaults initialized');
    const before = await worker.evaluate(() => new Promise(resolve => chrome.proxy.settings.get({ incognito:false }, resolve)));
    const page = app.page; page.on('pageerror', error => errors.push(error.message));
    verify(await page.locator('.content-section:visible').count() === 1, 'Real extension CSP and options initialize');
    const theme = page.locator('#theme-toggle');
    await page.locator('html[data-theme="light"]').waitFor();
    verify(await theme.getAttribute('aria-label') === 'Увімкнути темну тему', 'Light is the initial theme');
    await theme.click();
    await page.locator('html[data-theme="dark"]').waitFor();
    await page.reload();
    await page.locator('html[data-theme="dark"]').waitFor();
    verify(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme === 'dark'), 'Theme persists through reload');
    const themePopup = await context.newPage();
    await themePopup.setViewportSize({width:320, height:600});
    await themePopup.goto(new URL('popup.html', page.url()).href);
    await themePopup.locator('html[data-theme="dark"]').waitFor();
    verify(await themePopup.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
      document.querySelector('.sun-icon').getBoundingClientRect().width > 0), 'Popup opens dark with no horizontal overflow');
    await themePopup.locator('#lang-toggle').click();
    await page.locator('html[lang="en"]').waitFor();
    verify(await theme.getAttribute('aria-label') === 'Switch to light theme', 'Theme labels follow the selected language');
    await themePopup.locator('#lang-toggle').click();
    await page.locator('html[lang="uk"]').waitFor();
    await themePopup.locator('#theme-toggle').click();
    await page.locator('html[data-theme="light"]').waitFor();
    verify(await page.evaluate(async () => (await chrome.storage.local.get('theme')).theme === 'light'), 'Popup theme changes update open settings');
    await themePopup.close();
    await page.locator('.proxy-profile-button').first().click();
    const send = payload => page.evaluate(message => chrome.runtime.sendMessage(message), payload);
    verify(await page.locator('.accordion-header').isDisabled(), 'Fresh SOCKS configuration does not expose unsupported auth');
    verify(!await page.evaluate(()=>chrome.permissions.contains({permissions:['clipboardRead']})), 'Clipboard permission is optional on install');
    const handled = await page.locator('#proxy-host').evaluate((field, port) => {
      const data = new DataTransfer();
      data.setData('text/plain', '127.0.0.1:' + port + ':fixture-user:pa:ss@100%');
      return !field.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }, proxy.address().port);
    verify(handled && await page.locator('#proxy-type').inputValue() === 'http'
      && await page.locator('#proxy-password').inputValue() === 'pa:ss@100%', 'Real options page splits provider-format paste without clipboard permission');
    await page.locator('#btn-toggle-password').click();
    verify(await page.locator('.eye-closed').isVisible() && await page.locator('.eye-open').isHidden(), 'Password icon switches under real extension CSP');
    await page.locator('#btn-toggle-password').click();
    await page.locator('#btn-save-proxy').click();
    await page.waitForFunction(() => document.getElementById('proxy-form').getAttribute('aria-busy') === 'false');
    const saved = await worker.evaluate(() => chrome.storage.local.get('proxyConfig'));
    verify(saved.proxyConfig.host === '127.0.0.1' && saved.proxyConfig.port === proxy.address().port && saved.proxyConfig.username === 'fixture-user' && saved.proxyConfig.password === 'pa:ss@100%', 'Real options form saves its complete configuration');
    verify(await page.locator('#global-status-alert .alert-success').isVisible() && await page.locator('#global-status-alert .alert-error').isHidden(), 'Real save confirmation has one correct icon');
    const secondEditor = await context.newPage();
    await secondEditor.goto(page.url());
    await secondEditor.locator('.proxy-profile-button').first().click();
    await page.locator('#proxy-name').fill('Proxy fixture');
    const nextPort = saved.proxyConfig.port === 65535 ? 65534 : saved.proxyConfig.port + 1;
    await secondEditor.locator('#proxy-port').fill(String(nextPort));
    await secondEditor.locator('#btn-save-proxy').click();
    await secondEditor.locator('#global-status-alert.success').waitFor();
    await page.locator('#btn-save-proxy').click();
    await page.waitForFunction(port=>document.getElementById('proxy-port').value===String(port), nextPort);
    const merged = await worker.evaluate(()=>chrome.storage.local.get(['proxyConfig','proxyProfiles']));
    verify(merged.proxyConfig.port===nextPort && merged.proxyProfiles[0].name==='Proxy fixture', 'Parallel settings tabs preserve a concurrent port edit when saving a name');
    await secondEditor.close();
    await page.locator('#proxy-port').fill(String(saved.proxyConfig.port));
    await page.locator('#btn-save-proxy').click();
    await page.waitForFunction(()=>document.getElementById('proxy-form').getAttribute('aria-busy')==='false');
    verify((await send({ action:'REPLACE_SITES',sites:[site] })).success, 'Real site list save succeeds');
    await page.locator('#tab-link-sites').click();
    await page.locator('#sites-textarea').fill(site + '\neditor.test');
    await send({action:'ADD_SITE',domain:'parallel.test'});
    await page.locator('#btn-save-sites').click();
    await page.waitForFunction(()=>document.querySelector('#sites-textarea').value.includes('parallel.test'));
    verify((await worker.evaluate(()=>chrome.storage.local.get('proxySites'))).proxySites.join(',') === [site,'editor.test','parallel.test'].join(','), 'Bulk save merges changes from another extension page');
    verify((await send({ action:'SET_PROXY_ENABLED',enabled:true })).success, 'Real PAC applies');
    const active = await worker.evaluate(() => chrome.storage.local.get('proxyStatus'));
    verify(active.proxyStatus.state === 'active', 'Active status follows effective settings');
    const destination = await context.newPage(); destination.on('pageerror', error => errors.push(error.message));
    await destination.goto('http://' + site + './surfflow-fixture', { waitUntil:'domcontentloaded',timeout:15000 });
    verify(await destination.title() === 'SurfFlow proxy fixture', 'Absolute DNS hostname reaches the proxy fixture');
    verify(requests.some(req => req.url.includes(site + '.') && req.authenticated), 'Browser authenticates to selected proxy');
    await destination.close();
    verify((await send({ action:'SET_PROXY_ENABLED',enabled:false })).success, 'Disabling succeeds');
    const after = await worker.evaluate(() => new Promise(resolve => chrome.proxy.settings.get({ incognito:false }, resolve)));
    verify(JSON.stringify(after.value) === JSON.stringify(before.value), 'Disabling restores underlying browser policy');
    verify(after.levelOfControl !== 'controlled_by_this_extension', 'SurfFlow releases its override');
    verify(await page.locator('#extension-version').textContent() === 'SurfFlow ' + await worker.evaluate(() => chrome.runtime.getManifest().version),
      'Settings show the installed manifest version');

    // Fill the disposable test profile to the exact local quota. Adding a site fits,
    // but rewriting "empty" as "active" needs one more byte.
    await send({ action:'REPLACE_SITES', sites:[] });
    await send({ action:'SET_PROXY_ENABLED', enabled:true });
    const domain = 'quota.test';
    await page.evaluate(async domain => {
      const local = chrome.storage.local;
      const room = local.QUOTA_BYTES - await local.getBytesInUse(null);
      const growth = JSON.stringify([domain]).length - JSON.stringify([]).length;
      await local.set({padding:'x'.repeat(room - growth - 'padding'.length - 2)});
    }, domain);
    try {
      verify((await send({action:'ADD_SITE',domain})).success, 'Adding the last site fits the real browser quota');
      const status = await page.evaluate(async () => ({
        session: (await chrome.storage.session.get('routingStatusFallback')).routingStatusFallback,
        badge: await chrome.action.getBadgeText({}),
        route: await new Promise(resolve => chrome.proxy.settings.get({incognito:false},resolve))
      }));
      verify(status.session?.state === 'active' && status.badge === '1' &&
        status.route.value.pacScript?.data.includes(domain), 'Full storage preserves the verified active route and toolbar count');
      const popup = await context.newPage();
      await popup.goto(new URL('popup.html', page.url()).href);
      await popup.locator('.status-bar.active').waitFor();
      verify(await popup.locator('.status-bar.active').isVisible(), 'A fresh popup reads the active status from session storage');
      await popup.close();
    } finally {
      await page.evaluate(() => chrome.storage.local.remove('padding'));
      await send({action:'SET_PROXY_ENABLED',enabled:false});
    }
    verify(errors.length === 0, 'No real extension runtime errors');
    const result = {version:await worker.evaluate(() => chrome.runtime.getManifest().version),checks,passed:checks,authenticatedRequests:requests.filter(req=>req.authenticated).length,errors};
    if (process.env.INTEGRATION_REPORT) fs.writeFileSync(process.env.INTEGRATION_REPORT, JSON.stringify(result,null,2)+'\n');
    console.log(JSON.stringify(result,null,2));
  } finally {
    if(context) await context.close(); await new Promise(resolve=>proxy.close(resolve));
    if (path.dirname(profile) !== path.resolve(os.tmpdir()) || !path.basename(profile).startsWith('surfflow-integration-')) throw new Error('Unexpected integration profile');
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:10,retryDelay:100});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
