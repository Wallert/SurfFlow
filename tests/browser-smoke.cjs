/* Optional browser checks. Requires Playwright and an installed test browser.
   The Chrome API is mocked; no browser/profile proxy setting is changed. */
const { chromium } = require('playwright');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const mock = `
const state={proxyEnabled:true,autoDetect:true,badgeDisplay:'count',language:'uk',proxySites:['example.com','reddit.com'],proxyConfig:{type:'http',host:'proxy.test',port:8080,username:'',password:''},proxyStatus:{state:'active'}};
const listeners=[],messages=[]; let failure='',pendingTest=null,heldAction='',pendingAction=null,tabURL='https://sub.example.com./';
let clipboardText='', clipboardAllowed=false, clipboardReads=0;
const area={get:async()=>{if(new URL(location.href).searchParams.has('storageError'))throw new Error('Storage unavailable');return structuredClone(state);},set:async obj=>{const changes={};for(const k in obj){changes[k]={oldValue:state[k],newValue:obj[k]};state[k]=obj[k];}listeners.forEach(fn=>fn(changes,'local'));}};
window.preview={state,messages,optionsOpened:0,change:obj=>area.set(obj),tab:url=>{tabURL=url;},hold:action=>{heldAction=action;},finishAction:()=>{const done=pendingAction;pendingAction=null;heldAction='';done?.();},fail:value=>{failure=value;},finishTest:()=>{const done=pendingTest;pendingTest=null;return done?.();}};
preview.clipboard=(value, allowed)=>{clipboardText=value;clipboardAllowed=allowed;};
preview.clipboardReads=()=>clipboardReads;
Object.defineProperty(navigator,'clipboard',{value:{readText:async()=>{clipboardReads++;return clipboardText;}}});
async function respond(m) {
  if (failure) { const error=failure; failure=''; return typeof error==='string' ? {success:false,error} : error; }
  if (m.action==='ADD_SITE') await area.set({proxySites:[...new Set([...state.proxySites,m.domain])]});
  if (m.action==='REMOVE_SITE') await area.set({proxySites:state.proxySites.filter(d=>d!==m.domain)});
  if (m.action==='REPLACE_SITES') {
    await area.set({proxySites:m.sites});
    return {success:true,sites:m.sites};
  }
  if (m.action==='SET_PROXY_ENABLED') await area.set({proxyEnabled:m.enabled,proxyStatus:{state:m.enabled?'active':'disabled'}});
  if (m.action==='SET_BADGE_DISPLAY') await area.set({badgeDisplay:m.display});
  if (m.action==='RESTORE_BACKUP') await area.set({...SurfFlowCore.parseBackup(m.backup),proxyEnabled:false,proxyStatus:{state:'disabled'}});
  if (m.action==='TEST_PROXY') {
    const {type,host,port}=m.config;
    await area.set({proxyLastTest:{state:'success',checkedAt:Date.now(),country:'DE',authUnverified:true,endpoint:{type,host,port}}});
    return {success:true,country:'DE',authUnverified:true};
  }
  const {proxyProfiles,activeProxyId} = SurfFlowCore.proxyProfileState(state);
  if (m.action==='SAVE_PROXY_CONFIG') {
    const id=m.profileId ?? crypto.randomUUID();
    const profile={id,name:m.name,config:m.config};
    await area.set({
      proxyProfiles:[...proxyProfiles.filter(item=>item.id!==id),profile],
      ...(!activeProxyId || activeProxyId===id ? {activeProxyId:id,proxyConfig:m.config} : {})
    });
    return {success:true,profileId:id};
  }
  if (m.action==='CLEAR_PROXY_CONFIG') await area.set({
    proxyProfiles:proxyProfiles.filter(item=>item.id!==m.profileId),
    ...(activeProxyId===m.profileId ? {activeProxyId:null,proxyConfig:null,proxyEnabled:false} : {})
  });
  if (m.action==='ACTIVATE_PROXY_PROFILE') await area.set({
    activeProxyId:m.profileId,proxyConfig:proxyProfiles.find(item=>item.id===m.profileId).config
  });
  return {success:true};
}
window.chrome={
  permissions:{request:async({permissions})=>clipboardAllowed && permissions.includes('clipboardRead')},
  storage:{local:area,session:{get:async()=>({})},onChanged:{addListener:fn=>listeners.push(fn)}},
  runtime:{getManifest:()=>({version:'0.0.0'}),lastError:null,sendMessage:(m,cb)=>{
    messages.push(m);
    const run=()=>respond(m).then(cb);
    if(m.action===heldAction)pendingAction=run;
    else if(m.action==='TEST_PROXY'){
      const {type,host,port}=m.config;
      area.set({proxyLastTest:{state:'pending',checkedAt:Date.now(),endpoint:{type,host,port}}});
      pendingTest=run;
    }
    else run();
  },openOptionsPage:()=>{preview.optionsOpened++;return Promise.resolve();}},
  tabs:{query:async()=>[{id:1,url:tabURL}],get:async()=>({id:1,url:tabURL}),reload:async()=>{}}
};
`;
function serve(req, res) {
  const route = new URL(req.url, 'http://localhost').pathname;
  if (route === '/__mock.js') { res.setHeader('Content-Type', 'text/javascript'); return res.end(mock); }
  const file = path.resolve(root, '.' + decodeURIComponent(route));
  if (!file.startsWith(root + path.sep)) { res.statusCode = 403; return res.end(); }
  fs.readFile(file, (error, bytes) => {
    if (error) { res.statusCode = 404; return res.end(); }
    const ext = path.extname(file);
    res.setHeader('Content-Type', ({ '.html': 'text/html;charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ttf': 'font/ttf' })[ext] || 'text/plain');
    if (ext === '.html') {
      res.setHeader('Content-Security-Policy', JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'))).content_security_policy.extension_pages);
      bytes = bytes.toString().replace('<script src=', '<script src="/__mock.js"></script><script src=');
    }
    res.end(bytes);
  });
}
async function main() {
  const server = http.createServer(serve); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser, checks = 0;
  const verify = (value, message) => { assert.ok(value, message); checks++; };
  try {
    browser = await chromium.launch({ headless: true, ...(process.env.UI_BROWSER ? { executablePath: process.env.UI_BROWSER } : {}) });
    const page = await browser.newPage({ viewport: { width: 1100, height: 800 }, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error' && /Content Security Policy|violates/.test(message.text())) errors.push(message.text()); });
    const url = 'http://127.0.0.1:' + server.address().port;
    await page.goto(url + '/options.html'); await page.locator('.proxy-profile-button').first().waitFor();
    await page.evaluate(() => document.fonts.ready);
    verify(await page.locator('.content-section:visible').count() === 1, 'Only the active options section is visible');
    verify(await page.locator('#proxy-editor').isHidden() && await page.locator('#btn-new-proxy').isVisible(), 'Settings opens to saved proxies with one add action');
    verify(await page.locator('.eye-closed:visible').count() === 0, 'Hidden password icon is hidden under CSP');
    verify(await page.locator('#badge-display-count').isChecked(),'Toolbar defaults to the domain counter');
    await page.evaluate(() => {
      const local = chrome.storage.local, set = local.set;
      local.set = async () => { local.set = set; throw new Error('Theme save failed'); };
    });
    await page.locator('#theme-toggle').click();
    verify(await page.locator('html[data-theme="light"]').count() === 1 &&
      (await page.locator('#global-status-alert').innerText()).includes('Theme save failed'),
      'Failed theme saves keep the previous theme and show an error');
    await page.locator('#dismiss-options-alert').click();

    await page.locator('#badge-display-status').check();
    await page.waitForFunction(()=>!document.getElementById('badge-display-status').disabled);
    verify(await page.evaluate(()=>preview.state.badgeDisplay)==='status','Status-only mode saves immediately');
    await page.reload(); await page.evaluate(()=>document.fonts.ready);
    // Each mock page is a fresh extension snapshot; simulate the persisted choice.
    await page.evaluate(()=>preview.change({badgeDisplay:'status'}));
    verify(await page.locator('#badge-display-status').isChecked(),'External preference updates synchronize the radio selection');
    await page.locator('#lang-toggle-options').click();
    verify((await page.locator('.toolbar-card').innerText()).includes('Status only'),'Toolbar preferences follow English language');
    await page.evaluate(()=>preview.fail('storage failed')); await page.locator('#badge-display-count').click();
    await page.waitForFunction(()=>!document.getElementById('badge-display-count').disabled);
    verify(await page.locator('#badge-display-status').isChecked(),'Failed save rolls back the visible toolbar selection');
    verify((await page.locator('#badge-feedback').innerText()).includes('Could not save'),'Failed badge save has inline feedback');
    await page.locator('#badge-display-count').check();
    await page.waitForFunction(()=>!document.getElementById('badge-display-count').disabled);
    verify(await page.evaluate(()=>preview.state.badgeDisplay)==='count','Counter can be restored without submitting the proxy form');
    await page.locator('#lang-toggle-options').click();
    await page.setViewportSize({width:375,height:800});
    await page.locator('.toolbar-card').scrollIntoViewIfNeeded();
    verify(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Badge choices fit narrow settings');
    if(process.env.SCREENSHOT_DIR) await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'toolbar-settings-narrow.png'),fullPage:true});
    await page.setViewportSize({width:1100,height:800});
    await page.locator('.proxy-profile-button').first().click();
    verify(await page.locator('#btn-new-proxy').isHidden() && await page.locator('#btn-save-proxy').innerText()==='Зберегти зміни', 'Editing shows the save action in place of the add action');
    await page.locator('#proxy-host').fill('proxy.test:8');
    verify(await page.locator('#proxy-host').inputValue() === 'proxy.test:8', 'Typing a port is not prematurely parsed');
    const typeBeforeIPv6 = await page.locator('#proxy-type').inputValue();
    const portBeforeIPv6 = await page.locator('#proxy-port').inputValue();
    await page.locator('#proxy-host').fill('2001:1234:abcd::1');
    await page.locator('#proxy-port').focus();
    verify(await page.locator('#proxy-host').inputValue()==='2001:1234:abcd::1' && await page.locator('#proxy-type').inputValue()===typeBeforeIPv6 && await page.locator('#proxy-port').inputValue()===portBeforeIPv6,'Bare IPv6 stays in the host field without changing protocol or port');
    await page.locator('#proxy-host').fill('https://user:pa:ss@word@[2001:db8::1]:8443');
    await page.locator('#proxy-port').click();
    verify(await page.locator('#proxy-password').inputValue() === 'pa:ss@word', 'Password separators retained');
    verify(await page.locator('#proxy-host').inputValue() === '[2001:db8::1]', 'IPv6 imported');
    verify(await page.locator('#auth-accordion-content').evaluate(el => !el.inert), 'Imported authentication inputs are usable');
    await page.locator('#btn-toggle-password').click();
    verify(await page.locator('#proxy-password').getAttribute('type') === 'text', 'Password show control works');
    verify(await page.locator('.eye-closed').isVisible() && await page.locator('.eye-open').isHidden(), 'Password visibility icon follows the revealed state');
    await page.locator('#btn-toggle-password').click();
    verify(await page.locator('#proxy-password').getAttribute('type') === 'password', 'Password hide control works');
    verify(await page.locator('.eye-open').isVisible() && await page.locator('.eye-closed').isHidden(), 'Password visibility icon follows the hidden state');
    await page.locator('#tab-link-sites').click();
    await page.locator('#sites-textarea').fill('example.com\ninvalid_domain.test\nother.test');
    await page.locator('#btn-save-sites').click();
    verify((await page.locator('#global-status-alert').innerText()).includes('2'), 'Bulk error identifies the invalid line');
    verify(await page.locator('#sites-textarea').getAttribute('aria-invalid') === 'true', 'Invalid bulk input is associated with an inline error');
    await page.locator('#lang-toggle-options').click();
    verify((await page.locator('#global-status-alert').innerText()).includes('Invalid lines: 2'), 'Visible validation message follows the selected language');
    await page.locator('#lang-toggle-options').click();
    verify(await page.evaluate(() => preview.state.proxySites.length) === 2, 'Invalid bulk edit preserves previous stored list');
    await page.locator('#sites-textarea').fill('example.com.\nwww.example.com\nother.test'); await page.locator('#btn-save-sites').click();
    verify(await page.locator('#sites-textarea').getAttribute('aria-invalid') === null, 'Editing clears obsolete field errors');
    verify(await page.evaluate(() => JSON.stringify(preview.state.proxySites)) === '["example.com","other.test"]', 'Valid bulk list normalized and deduplicated');
    await page.locator('#sites-textarea').fill('unsaved.test'); await page.locator('#tab-link-help').click();
    await page.evaluate(() => preview.change({ proxySites: ['external.test'] })); await page.locator('#tab-link-sites').click();
    verify(await page.locator('#sites-textarea').inputValue() === 'unsaved.test', 'External changes preserve unfocused dirty site draft');
    await page.locator('#tab-link-proxy').click(); await page.evaluate(() => preview.change({ proxyConfig: { type:'http',host:'external.proxy',port:80 } }));
    verify(await page.locator('#proxy-host').inputValue() === '[2001:db8::1]', 'External settings preserve dirty proxy draft');
    await page.evaluate(() => preview.fail('<img src=x onerror="window.xss=true">')); await page.locator('#btn-save-proxy').click();
    verify(await page.locator('#global-status-alert img').count() === 0, 'Runtime error text is escaped');
    verify(await page.locator('#global-status-alert .alert-error').isVisible() && await page.locator('#global-status-alert .alert-success').isHidden(), 'Options error shows only its error icon');
    verify(await page.locator('#proxy-host').inputValue() === '[2001:db8::1]', 'Failed save keeps form data');
    await page.clock.install(); await page.clock.fastForward(11000);
    verify(await page.locator('#global-status-alert').isVisible(), 'Options error persists long enough to read and act');
    await page.locator('#dismiss-options-alert').click();
    verify(await page.locator('#global-status-alert').isHidden(), 'Options errors can be dismissed');
    await page.locator('#btn-test-connection').click();
    verify(await page.locator('#proxy-host').isDisabled(), 'Test locks its form controls');
    verify(await page.locator('#last-test').isVisible(), 'The editor shows a pending diagnostic');
    await page.locator('#lang-toggle-options').click(); await page.evaluate(() => preview.finishTest());
    await page.waitForFunction(() => !document.getElementById('proxy-host').disabled);
    verify((await page.locator('#btn-test-connection').innerText()).includes('Test Connection'), 'Language change during test survives completion');
    await page.locator('#lang-toggle-options').click();
    verify((await page.locator('#last-test.is-success').innerText()).includes('Німеччина'), 'Completed test message switches language');
    verify(await page.locator('#global-status-alert').isHidden(), 'The editor shows one test result');
    await page.locator('#lang-toggle-options').click();
    const beforeDraftTest = await page.evaluate(() => ({config: JSON.stringify(preview.state.proxyConfig), messages: preview.messages.length}));
    await page.locator('#btn-test-connection').click();
    verify(await page.evaluate(count => preview.messages.length === count + 1 && preview.messages.at(-1).action === 'TEST_PROXY', beforeDraftTest.messages),'A single click starts a draft test');
    await page.locator('#tab-link-sites').click();
    await page.evaluate(()=>preview.finishTest()); await page.waitForFunction(()=>!document.getElementById('proxy-host').disabled);
    await page.locator('#tab-link-proxy').click();
    verify((await page.locator('#last-test.is-success').innerText()).includes('Germany'),'A draft test completes while another settings tab is open');
    verify(await page.evaluate(()=>JSON.stringify(preview.state.proxyConfig))===beforeDraftTest.config,'A test leaves the saved proxy configuration intact');
    await page.locator('#proxy-host').fill('[2001:db8::1]');
    await page.evaluate(()=>preview.fail({success:false,code:'PROXY_CONTROL_BLOCKED',error:'Proxy controlled elsewhere'}));
    await page.locator('#btn-test-connection').click(); await page.evaluate(()=>preview.finishTest());
    await page.waitForFunction(()=>!document.getElementById('proxy-host').disabled);
    verify((await page.locator('#last-test.is-error').innerText()).includes('Test not started'),'Proxy control conflict uses a clear localized preflight message');
    await page.locator('#lang-toggle-options').click();
    verify((await page.locator('#last-test.is-error').innerText()).includes('Тест не розпочато'),'Control conflict message follows language changes');
    await page.locator('#lang-toggle-options').click();
    const deleteDialog = page.locator('#proxy-delete-dialog');
    const deleteFirstProxy = page.locator('[data-proxy-action="delete"]').first();
    const confirmDeletion = page.locator('#btn-confirm-delete-proxy');
    await deleteFirstProxy.click();
    verify(await deleteDialog.isVisible() && (await page.locator('#proxy-delete-note').innerText()).includes('disable SurfFlow'),'Deleting the active proxy asks for confirmation and explains the effect');
    const beforeDelete = await page.evaluate(()=>preview.messages.length);
    await page.locator('#btn-cancel-delete-proxy').press('Escape');
    verify(await deleteDialog.isHidden() && await page.evaluate(()=>preview.messages.length)===beforeDelete,'Escape cancels deletion without sending a mutation');
    await page.evaluate(() => preview.fail('clear failed'));
    await deleteFirstProxy.click(); await confirmDeletion.click();
    await page.waitForFunction(()=>!document.getElementById('proxy-host').disabled);
    verify(await page.locator('#proxy-host').inputValue() === '[2001:db8::1]', 'Failed clear preserves credentials');
    await deleteFirstProxy.click(); await confirmDeletion.click();
    await page.locator('#proxy-list-empty').waitFor({state:'visible'});
    verify(await page.locator('#proxy-editor').isHidden() && await page.locator('#proxy-list-empty').isVisible(), 'Successful deletion returns to the empty list');
    await page.locator('#btn-new-proxy').click();
    verify(await page.locator('.accordion-header').isDisabled(), 'SOCKS does not offer unsupported authentication');
    await page.locator('#btn-save-proxy').click();
    verify(await page.locator('#proxy-host').getAttribute('aria-invalid') === 'true', 'Empty host identifies its field');
    verify(await page.locator('#proxy-host').evaluate(el => el === document.activeElement), 'Validation focuses the first invalid field');
    await page.locator('#proxy-host').fill('127.0.0.1'); await page.locator('#proxy-port').fill('65536'); await page.locator('#btn-save-proxy').click();
    verify(await page.locator('#proxy-port').getAttribute('aria-invalid') === 'true', 'Out of range port identifies its field');
    await page.locator('#proxy-port').fill('1080'); await page.locator('#proxy-type').selectOption('http'); await page.locator('.accordion-header').click();
    await page.locator('#proxy-username').fill('alice'); await page.locator('#proxy-password').fill('draft-secret');
    await page.locator('#proxy-type').selectOption('socks5');
    verify(await page.locator('#proxy-password').isDisabled(), 'SOCKS ignores unavailable credential fields');
    await page.locator('#proxy-type').selectOption('http');
    verify(await page.locator('#proxy-password').inputValue() === 'draft-secret' && await page.locator('#proxy-password').isVisible(), 'Switching protocol preserves an HTTP credential draft');
    await page.locator('#proxy-type').selectOption('socks5'); await page.locator('#btn-save-proxy').click();
    verify(await page.evaluate(() => preview.state.proxyConfig.username === '' && preview.state.proxyConfig.password === ''), 'SOCKS saves without stray HTTP credentials');
    await page.locator('.proxy-profile-button').first().click();
    await page.locator('#proxy-host').fill('socks5://user:password@proxy.test:1080'); await page.locator('#proxy-port').click();
    verify(await page.locator('#proxy-host').getAttribute('aria-invalid') === 'true', 'Explicit SOCKS credentials are rejected visibly');
    await page.locator('#proxy-host').fill('127.0.0.1');
    await page.evaluate(() => preview.change({ language: 'unexpected' }));
    verify(await page.locator('html').getAttribute('lang') === 'uk', 'Unknown language falls back safely');
    await page.locator('#proxy-type').selectOption('http');
    await page.locator('#proxy-host').fill('proxy.test'); await page.locator('#proxy-port').fill('8080');
    if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, 'after-options.png') });
    for (const width of [700, 690, 621, 375]) {
      await page.setViewportSize({ width, height: 800 }); await page.locator('#tab-link-help').click();
      verify(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Options fit width ' + width);
      await page.locator('#tab-link-proxy').click();
      if (await page.locator('.accordion-header').getAttribute('aria-expanded') !== 'true') await page.locator('.accordion-header').click();
      verify(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Expanded credentials fit width ' + width);
      const addressBox = await page.locator('#proxy-host').boundingBox();
      verify(addressBox.width>=200, 'The address field stays readable at width ' + width);
      if (width === 375 && process.env.SCREENSHOT_DIR) await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, 'after-options-narrow.png'), fullPage: true });
    }
    await page.setViewportSize({width:1100,height:800});
    await page.evaluate(()=>{
      const config={type:'http',host:'proxy.test',port:8080,username:'backup-private-user',password:'backup-private-password'};
      const {activeProxyId}=preview.state;
      const proxyProfiles=preview.state.proxyProfiles.map(profile=>profile.id===activeProxyId ? {...profile,config} : profile);
      return preview.change({proxyProfiles,proxyConfig:config});
    });
    await page.locator('#btn-test-connection').click(); await page.evaluate(()=>preview.finishTest());
    await page.locator('#last-test').waitFor({state:'visible'});
    verify((await page.locator('#last-test').innerText()).includes('Останній тест') && (await page.locator('#last-test').innerText()).includes('proxy.test:8080') && (await page.locator('#last-test').innerText()).includes('Німеччина'),'Last diagnostic shows its endpoint, timestamp and localized country');
    await page.locator('#lang-toggle-options').click();
    verify((await page.locator('#last-test').innerText()).includes('Germany'),'Diagnostic history follows the selected language');
    verify((await page.locator('#last-test').innerText()).includes('did not verify the entered credentials'),'Editor distinguishes a successful connection from verified credentials');
    await page.locator('#tab-link-sites').click();
    const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#btn-export-backup').click()]);
    const savedBackup=JSON.parse(fs.readFileSync(await download.path(),'utf8'));
    verify(!JSON.stringify(savedBackup).includes('backup-private-'),'Downloaded backup excludes login and password');
    await page.evaluate(()=>preview.change({proxySites:Array.from({length:20000},(_,i)=>'example-long-domain-'+i+'.test')}));
    const [largeDownload] = await Promise.all([page.waitForEvent('download'),page.locator('#btn-export-backup').click()]);
    const largeFile = await largeDownload.path();
    verify(fs.statSync(largeFile).size>512*1024, 'Large fixture exceeds the previous backup limit');
    await page.locator('#backup-file').setInputFiles(largeFile);
    await page.locator('#backup-preview').waitFor();
    verify((await page.locator('#backup-summary').innerText()).includes('20000'),'A large exported backup can be imported with all its domains');
    await page.locator('#btn-apply-backup').click();
    await page.locator('#backup-preview').waitFor({state:'hidden'});
    verify(await page.evaluate(()=>preview.state.proxySites.length===20000 && preview.state.proxySites.at(-1)==='example-long-domain-19999.test'),'Large backup restores the last domain as well as the count');
    const imported={format:'surfflow-backup',version:1,settings:{proxyConfig:{type:'http',host:'imported.proxy',port:3128},proxySites:['imported.test','other.test']}};
    await page.locator('#backup-file').setInputFiles({name:'backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(imported))});
    await page.locator('#backup-preview').waitFor();
    verify(await page.locator('#backup-preview').isVisible() && (await page.locator('#backup-summary').innerText()).includes('imported.proxy'),'Backup import previews the validated replacement');
    verify(await page.evaluate(()=>preview.state.proxyConfig.host)==='proxy.test','Preview does not change saved settings');
    await page.locator('#btn-cancel-backup').click();
    verify(await page.locator('#backup-preview').isHidden(),'Backup preview can be cancelled');
    await page.locator('#backup-file').setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from('{invalid')});
    await page.waitForFunction(()=>document.getElementById('global-status-alert').textContent.includes('invalid JSON'));
    verify((await page.locator('#global-status-alert').innerText()).includes('invalid JSON'),'Malformed backup fails visibly without changing settings');
    await page.locator('#backup-file').setInputFiles({name:'backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(imported))});
    await page.evaluate(()=>preview.fail('restore failed')); await page.locator('#btn-apply-backup').click();
    verify(await page.evaluate(()=>preview.state.proxyConfig.host)==='proxy.test' && await page.locator('#backup-preview').isVisible(),'Failed restore preserves saved settings and its retry preview');
    await page.locator('#btn-apply-backup').click();
    verify(await page.evaluate(()=>!preview.state.proxyEnabled && preview.state.proxyConfig.host==='imported.proxy' && !preview.state.proxyConfig.username),'Backup applies with routing disabled and no credentials');
    verify(await page.locator('#btn-import-backup').evaluate(el=>el===document.activeElement),'Backup completion restores keyboard focus');
    if(process.env.SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'after-options-backup.png')});
    await page.locator('#tab-link-proxy').click();
    await page.setViewportSize({width:1440,height:900});
    const optionsSize = await page.locator('.options-container').boundingBox();
    verify(optionsSize.width>=1300 && optionsSize.height>=840,'Wide settings uses the available desktop space');
    const original = await page.locator('.proxy-profile-button').first().getAttribute('data-profile-id');
    await page.locator('#btn-new-proxy').click();
    verify(await page.locator('#btn-new-proxy').isHidden() && await page.locator('#btn-save-proxy').innerText()==='Add Proxy','New editor shows a single Add Proxy action');
    const address = page.locator('#proxy-host');
    verify(await address.evaluate(el=>el===document.activeElement),'Adding a proxy focuses the address for keyboard paste');
    await page.evaluate(()=>preview.clipboard('203.0.113.7:3128:fixture:secret',false));
    await page.locator('#btn-paste-proxy').click();
    verify(await address.inputValue()==='' && await address.evaluate(el=>el===document.activeElement)
      && await page.evaluate(()=>preview.clipboardReads())===0 && (await page.locator('#global-status-alert').innerText()).includes('Ctrl+V'),'Denied clipboard access offers keyboard paste without reading the clipboard');
    async function pasteIntoAddress(text) {
      return address.evaluate((el, value)=>{
        const data=new DataTransfer(); data.setData('text/plain',value);
        return !el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
      },text);
    }
    verify(await pasteIntoAddress('203.0.113.7:3128:fixture:pa:ss@word')
      && await address.inputValue()==='203.0.113.7'
      && await page.locator('#proxy-port').inputValue()==='3128'
      && await page.locator('#proxy-type').inputValue()==='http'
      && await page.locator('#proxy-password').inputValue()==='pa:ss@word','Keyboard paste fills the separate fields and selects HTTP for credentials');
    verify(await pasteIntoAddress('203.0.113.7:65536:fixture:invalid-secret')
      && await address.inputValue()==='203.0.113.7'
      && !((await page.locator('#global-status-alert').innerText()).includes('invalid-secret')),'Malformed pasted credentials stay out of the address field and feedback');
    verify(await pasteIntoAddress('alice:123:abc@proxy.example:8080')
      && await address.inputValue()==='203.0.113.7'
      && await page.locator('#proxy-password').inputValue()==='pa:ss@word'
      && (await page.locator('#global-status-alert').innerText()).includes('Ambiguous proxy string'),
      'Ambiguous paste preserves the draft and requests a URI or separate fields');
    verify(await pasteIntoAddress('socks5h://demo:sample@proxy.example:1080')
      && await address.inputValue()==='203.0.113.7'
      && await page.locator('#proxy-type').inputValue()==='http'
      && await page.locator('#proxy-port').inputValue()==='3128'
      && await page.locator('#proxy-username').inputValue()==='fixture'
      && await page.locator('#proxy-password').inputValue()==='pa:ss@word'
      && (await page.locator('#global-status-alert').innerText()).includes('Unsupported proxy scheme'),
      'An unsupported URI scheme shows an error and preserves every connection field');
    await page.locator('#proxy-type').selectOption('https');
    await page.locator('#proxy-name').fill('Frankfurt');
    await page.evaluate(()=>preview.clipboard('frankfurt.proxy:1080:paste-user:pa:ss@word',true));
    await page.locator('#btn-paste-proxy').click();
    verify(await address.inputValue()==='frankfurt.proxy'
      && await page.locator('#proxy-port').inputValue()==='1080'
      && await page.locator('#proxy-type').inputValue()==='https'
      && await page.locator('#proxy-username').inputValue()==='paste-user'
      && await page.locator('#proxy-password').inputValue()==='pa:ss@word'
      && await page.locator('#proxy-password').getAttribute('type')==='password','Paste button fills the draft, keeps HTTPS selected, and masks the password');
    verify(await page.locator('#proxy-name').inputValue()==='Frankfurt'
      && await page.evaluate(()=>preview.state.proxyProfiles.length)===1,'Paste keeps the name and waits for an explicit save');
    await page.locator('#btn-save-proxy').click();
    await page.locator('#proxy-editor').waitFor({state:'hidden'});
    const addedItem = page.locator('.proxy-profile-item').filter({hasText:'Frankfurt'});
    const addedRow = addedItem.locator('[data-proxy-action="edit"]');
    const added = await addedRow.getAttribute('data-profile-id');
    verify(added!==original && await page.evaluate(()=>preview.state.activeProxyId)===original,'Saving another profile leaves the active proxy selected for routing');
    verify(await addedRow.evaluate(el=>el===document.activeElement),'Adding returns to the list and focuses the saved profile');
    const originalItem = page.locator('.proxy-profile-item').filter({hasText:'imported.proxy'});
    const originalActivate = originalItem.locator('[data-proxy-action="activate"]');
    const addedActivate = addedItem.locator('[data-proxy-action="activate"]');
    const addedTest = addedItem.locator('[data-proxy-action="test"]');
    const addedDelete = addedItem.locator('[data-proxy-action="delete"]');
    const buttonStyle = locator => locator.evaluate(button => {
      const style = getComputedStyle(button);
      return [style.backgroundColor, style.borderColor, style.borderRadius, style.padding, style.fontSize, style.fontWeight];
    });
    const editButtonStyle = JSON.stringify(await buttonStyle(addedRow));
    verify(JSON.stringify(await buttonStyle(addedActivate))===editButtonStyle
      && JSON.stringify(await buttonStyle(addedTest))===editButtonStyle
      && JSON.stringify(await buttonStyle(addedDelete))===editButtonStyle
      && await addedItem.locator('.proxy-profile-action:visible svg').count()===4,'All four proxy actions share the text-and-icon button style');
    verify(await addedActivate.isVisible() && await originalActivate.isHidden(),'Only an inactive proxy offers row activation');
    await page.evaluate(()=>preview.fail('Activation failed'));
    await addedActivate.click();
    await page.locator('#global-status-alert .alert-error').waitFor({state:'visible'});
    verify(await addedActivate.evaluate(el=>el===document.activeElement)
      && await page.evaluate(()=>preview.state.activeProxyId)===original,'A failed row activation keeps the old proxy active and returns focus for retry');
    await addedActivate.press('Enter');
    await originalActivate.waitFor({state:'visible'});
    verify(await page.evaluate(()=>preview.state.activeProxyId)===added
      && await addedItem.locator('.proxy-profile-active').isVisible()
      && await addedActivate.isHidden()
      && await addedRow.evaluate(el=>el===document.activeElement)
      && await page.locator('#proxy-editor').isHidden(),'Row activation moves the active marker and focuses the new active row without opening the editor');
    await originalActivate.click();
    await addedActivate.waitFor({state:'visible'});
    const beforeRowTest = await page.evaluate(()=>preview.messages.length);
    const rowBeforeTest = await addedItem.boundingBox();
    await addedTest.click();
    verify(await addedItem.locator('.proxy-profile-result.is-pending').isVisible()
      && await originalItem.locator('.proxy-profile-result').isHidden(),'The pending indicator stays beside the proxy under test');
    await page.evaluate(()=>preview.finishTest());
    await addedItem.locator('.proxy-profile-result').waitFor({state:'visible'});
    verify((await addedItem.locator('.proxy-profile-result').innerText()).includes('Germany')
      && await originalItem.locator('.proxy-profile-result').isHidden(),'The connection result and country appear only in the tested row');
    const resultBounds = await addedItem.locator('.proxy-profile-result').boundingBox();
    const endpointBounds = await addedItem.locator('.proxy-profile-endpoint').boundingBox();
    verify(resultBounds.x>=endpointBounds.x+endpointBounds.width
      && Math.abs(resultBounds.y+resultBounds.height/2-endpointBounds.y-endpointBounds.height/2)<1,
      'The country appears beside the endpoint');
    const hintButton = addedItem.locator('.result-hint-button');
    const iconBounds = await hintButton.locator('svg').boundingBox();
    verify(iconBounds.width === 14 && iconBounds.height === 14 && Math.abs(iconBounds.y + 7 - resultBounds.y - resultBounds.height / 2) < 0.51,'The info icon is square and centered in the country badge');
    if (process.env.SCREENSHOT_DIR) await hintButton.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'credential-hint-badge.png')});
    const hint = addedItem.locator('[role="tooltip"]');
    verify(await hint.isHidden() && (await addedItem.boundingBox()).height===rowBeforeTest.height,'Unverified credentials keep the result row at its original height');
    await hintButton.hover();
    verify(await hint.isVisible() && (await hint.innerText()).includes('did not request the entered username and password') && (await addedItem.boundingBox()).height===rowBeforeTest.height,'Hovering the country explains the result without moving the row');
    await page.mouse.move(0,0);
    verify(await hint.isHidden(),'Moving away closes the hover hint');
    await hintButton.focus();
    verify(await hint.isVisible() && await hintButton.getAttribute('aria-describedby')===await hint.getAttribute('id'),'Keyboard focus opens the associated explanation');
    await hintButton.press('Escape');
    verify(await hint.isHidden() && await hintButton.evaluate(el=>document.activeElement===el),'Escape dismisses the explanation and preserves focus');
    await hintButton.click();
    verify(await hint.isVisible() && await page.locator('#proxy-editor').isHidden(),'Clicking the country opens only its explanation');
    const desktopViewport = page.viewportSize();
    await page.setViewportSize({width:375,height:800});
    const narrowRow = await addedItem.boundingBox();
    const narrowHint = await hint.boundingBox();
    verify(narrowHint.x>=0 && narrowHint.x+narrowHint.width<=375,'The open hint fits a narrow window');
    await page.locator('#proxy-list-title').click();
    verify(await hint.isHidden() && (await addedItem.boundingBox()).height===narrowRow.height,'Outside click closes the hint without shifting the narrow layout');
    await page.setViewportSize(desktopViewport);
    verify(await page.locator('#proxy-editor').isHidden()
      && await page.evaluate(count=>preview.messages.length===count+1 && preview.messages.at(-1).config.host==='frankfurt.proxy',beforeRowTest),
      'One click tests the saved proxy directly from its row');
    await page.evaluate(()=>preview.fail('Proxy connection failed'));
    await originalItem.locator('[data-proxy-action="test"]').click(); await page.evaluate(()=>preview.finishTest());
    const failedBadge = originalItem.locator('.proxy-profile-result.is-error');
    verify(await failedBadge.innerText()==='Failed' && await failedBadge.getAttribute('title')==='Proxy connection failed'
      && (await addedItem.locator('.proxy-profile-result').innerText()).includes('Germany'),'A failed test stays on its own row and preserves another proxy result');
    if(process.env.SCREENSHOT_DIR) await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'proxy-list-desktop.png')});
    await addedRow.click();
    verify(await page.locator('.proxy-profile-result:visible').count()===0 && await page.locator('#last-test').isHidden(),'Opening the tested proxy clears list results and hides the previous result for that same proxy');
    await page.locator('#btn-close-proxy').click();
    verify(await page.locator('.proxy-profile-result:visible').count()===0,'Returning to the list keeps prior results clear');
    const originalRow = originalItem.locator('[data-proxy-action="edit"]');
    await originalRow.click();
    verify(await page.locator('#proxy-host').inputValue()==='imported.proxy' && await originalItem.locator('.proxy-profile-active').isVisible(),'Selecting the first profile restores its endpoint and active marker');
    await page.locator('#proxy-name').fill('Unsaved name');
    await page.locator('#btn-close-proxy').click();
    verify(await page.locator('#proxy-editor').isVisible() && await page.locator('#proxy-name').inputValue()==='Unsaved name','Dismissing the discard confirmation keeps the draft');
    page.once('dialog', dialog=>dialog.accept());
    await page.locator('#btn-close-proxy').click();
    verify(await page.locator('#proxy-editor').isHidden() && await originalRow.evaluate(el=>el===document.activeElement),'Closing returns focus to the edited row');
    await addedRow.click();
    const listBox = await page.locator('.proxy-list-card').boundingBox(), editorBox = await page.locator('#proxy-editor').boundingBox();
    verify(listBox.y >= editorBox.y + editorBox.height && Math.abs(editorBox.width - listBox.width) < 1,
      'Saved profiles use the entire width below the editor on desktop');
    verify(await page.locator('#last-test').isHidden(),'Reopening the editor starts without a result');
    await page.locator('#btn-test-connection').click(); await page.evaluate(()=>preview.finishTest());
    await page.waitForFunction(()=>!document.getElementById('proxy-host').disabled);
    verify((await page.locator('#last-test.is-success').innerText()).includes('Germany') && await page.evaluate(()=>preview.state.activeProxyId)===original,'Testing an inactive profile displays the exit country and keeps the active profile');
    const activateProxy = page.locator('#btn-activate-proxy');
    await page.locator('#proxy-name').fill('Frankfurt edit');
    verify(await activateProxy.isDisabled() && await page.locator('#proxy-activate-note').isVisible(),'Unsaved changes explain why activation is disabled');
    await addedActivate.click();
    await originalActivate.waitFor({state:'visible'});
    verify(await page.locator('#proxy-name').inputValue()==='Frankfurt edit'
      && await page.evaluate(()=>preview.state.proxyProfiles.find(profile=>profile.id===preview.state.activeProxyId).name)==='Frankfurt',
      'Row activation uses the saved profile and preserves the open editor draft');
    await originalActivate.click();
    await addedActivate.waitFor({state:'visible'});
    await page.locator('#proxy-name').fill('Frankfurt');
    verify(await activateProxy.isEnabled() && await page.locator('#proxy-activate-note').isHidden(),'Restoring the saved values enables activation');
    await page.locator('#proxy-name').fill('Frankfurt saved');
    await page.locator('#btn-save-proxy').click();
    await page.locator('#global-status-alert .alert-success').waitFor({state:'visible'});
    verify(await page.locator('#proxy-editor').isVisible() && await activateProxy.isEnabled(),'Saving an existing proxy keeps the editor open with activation available');
    if(process.env.SCREENSHOT_DIR) {
      await page.locator('#section-proxy .section-title').scrollIntoViewIfNeeded();
      await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'proxy-profiles-desktop.png')});
    }
    await page.setViewportSize({width:375,height:800});
    verify(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Multiple proxy profiles fit narrow settings');
    if(process.env.SCREENSHOT_DIR) await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'proxy-profiles-narrow.png'),fullPage:true});
    await page.locator('#btn-activate-proxy').click();
    verify(await page.evaluate(()=>preview.state.activeProxyId)===added && await page.locator('#btn-activate-proxy').isHidden(),'Explicit activation applies the newly selected proxy');
    await originalItem.locator('[data-proxy-action="delete"]').click();
    verify(await deleteDialog.isVisible() && await page.locator('#proxy-delete-note').isHidden(),'An inactive proxy has its own delete confirmation');
    if(process.env.SCREENSHOT_DIR) await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'proxy-delete-narrow.png')});
    await confirmDeletion.click();
    await originalItem.waitFor({state:'detached'});
    verify(await page.locator('#proxy-editor').isVisible() && await page.evaluate(()=>preview.state.activeProxyId)===added,'Deleting an inactive proxy preserves the active server and the open editor');
    await page.setViewportSize({ width: 320, height: 600 }); await page.goto(url + '/popup.html');
    verify(await page.locator('#btn-unlock-current').isDisabled(), 'Parent domain rule covers an absolute subdomain URL');
    await page.locator('#search-input').fill('nothing');
    verify(await page.locator('#sites-count').innerText() === '2', 'Count reflects total sites during search');
    verify((await page.locator('#empty-state').innerText()).includes('запитом'), 'Search empty state differs from empty list');
    await page.evaluate(() => preview.change({ proxySites: ['example.com','nothing.test','other.test'] }));
    verify(await page.locator('#sites-list li').count() === 1, 'Storage updates preserve active search');
    await page.evaluate(() => preview.change({ proxyConfig: null }));
    verify(await page.locator('#proxy-picker-name').innerText()==='Додати проксі', 'External removal replaces the proxy name with the add action');
    await page.locator('#search-input').fill(''); await page.evaluate(() => preview.fail('remove failed')); await page.locator('.btn-remove').first().click();
    verify(await page.locator('#sites-list li').count() === 3, 'Failed removal preserves list');
    verify((await page.locator('#popup-alert').innerText()).includes('remove failed'), 'Failed removal is visible');
    verify(await page.locator('#popup-alert').evaluate(el => el.getBoundingClientRect().top >= document.querySelector('.quick-add-form').getBoundingClientRect().bottom), 'Popup error does not cover primary controls');
    await page.clock.fastForward(8000);
    verify(await page.locator('#popup-alert').isVisible(), 'Popup errors remain until dismissed');
    await page.locator('#dismiss-popup-alert').click();
    await page.evaluate(() => preview.hold('ADD_SITE'));
    await page.locator('#manual-domain-input').fill('first.test'); await page.locator('#btn-manual-add').click();
    await page.locator('#manual-domain-input').fill('next.test'); await page.locator('#lang-toggle').click(); await page.evaluate(() => preview.finishAction());
    await page.waitForFunction(() => !document.getElementById('btn-manual-add').disabled);
    verify(await page.locator('#manual-domain-input').inputValue() === 'next.test', 'Pending add does not erase the next domain being typed');
    verify((await page.locator('#popup-alert').innerText()).includes('added'), 'Add completion uses the current language');
    await page.locator('#lang-toggle').click();
    verify((await page.locator('#popup-alert').innerText()).includes('додано'), 'Visible popup feedback switches language');
    await page.locator('#manual-domain-input').fill('WWW.МІЙСАЙТ.УКР.'); await page.locator('#btn-manual-add').click();
    verify(await page.evaluate(() => preview.state.proxySites.includes('xn--80arbj0ai9k.xn--j1amh')), 'Manual domains normalize consistently');
    await page.evaluate(() => preview.change({ proxyConfig:{type:'http',host:'proxy.test',port:8080},proxyStatus:{state:'active'} }));
    await page.locator('#manual-domain-input').fill('invalid/path'); await page.locator('#btn-manual-add').click();
    verify(await page.locator('#manual-domain-input').getAttribute('aria-invalid') === 'true', 'Manual domain validation exposes the field error');
    verify(await page.locator('#popup-alert .alert-error').isVisible() && await page.locator('#popup-alert .alert-success').isHidden(), 'Popup error shows only its error icon');
    if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, 'after-popup-error.png') });
    await page.locator('#manual-domain-input').fill('127.1'); await page.locator('#btn-manual-add').click();
    verify((await page.locator('#popup-alert').innerText()).includes('напряму')
      && !(await page.evaluate(()=>preview.state.proxySites)).includes('127.0.0.1'), 'The popup explains why Chromium skips a loopback destination');
    await page.locator('#manual-domain-input').fill('');
    verify(await page.locator('#popup-alert').isHidden(), 'Correcting a manual domain clears obsolete feedback');
    await page.evaluate(() => preview.change({ proxySites: ['first.test','second.test','third.test'] }));
    await page.locator('.btn-remove').nth(1).focus(); await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelectorAll('.btn-remove').length === 2);
    verify(await page.locator('.btn-remove').nth(1).evaluate(el => el === document.activeElement), 'Keyboard removal moves focus to the next remaining row');
    await page.evaluate(() => { preview.tab('chrome://newtab/'); preview.change({ proxyConfig:null,proxySites:[],proxyEnabled:false,proxyStatus:{state:'disabled'} }); });
    await page.locator('#lang-toggle').click();
    verify(await page.locator('#btn-unlock-current').isEnabled(), 'Unconfigured proxy has a usable setup action on an internal tab');
    await page.locator('#btn-unlock-current').click();
    verify(await page.evaluate(() => preview.optionsOpened) === 1, 'Setup action opens proxy settings');
    if (await page.locator('#popup-alert').isVisible()) await page.locator('#dismiss-popup-alert').click();
    if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, 'after-popup-unconfigured.png') });
    await page.evaluate(() => preview.change({ proxySites: ['a'.repeat(63)+'.'+'b'.repeat(63)+'.test'], language: 'en' }));
    verify(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Long domains do not overflow popup');
    verify(await page.locator('.btn-remove').getAttribute('aria-label') !== null, 'Domain removal has an accessible name');
    await page.locator('#lang-toggle').focus(); await page.keyboard.press('Tab');
    verify(await page.locator('#global-toggle').evaluate(el => el === document.activeElement), 'Toggle is keyboard reachable');
    verify(await page.locator('.clay-toggle .clay-slider').first().evaluate(el => getComputedStyle(el).outlineStyle) !== 'none', 'Keyboard focus is visible on toggle');
    verify(await page.locator('.logo-image').evaluate(el => getComputedStyle(el).animationName) === 'none', 'Reduced motion suppresses decorative animation');
    await page.evaluate(() => preview.change({ proxySites:Array.from({length:1000},(_,i)=>'site'+i+'.test'),proxyConfig:{type:'http',host:'a'.repeat(63)+'.test',port:8080},proxyEnabled:true,proxyStatus:{state:'active'} }));
    await page.locator('#search-input').fill('site999');
    verify(await page.locator('#sites-list li').count() === 1 && await page.locator('#sites-count').innerText() === '1000', 'Large domain lists filter without losing the total count');
    verify(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Long proxy address and site list fit the popup');
    await page.locator('#search-input').fill('');
    verify(await page.locator('#sites-list li').count()===40, 'Broad searches render only the first group');
    await page.locator('.sites-list-container').evaluate(el=>{el.scrollTop=el.scrollHeight;});
    await page.waitForFunction(()=>document.querySelectorAll('#sites-list li').length===80);
    await page.locator('#sites-list .btn-remove').last().focus();
    verify(await page.locator('#sites-list li').count()>=120,'Scrolling and keyboard navigation can reach subsequent sites');
    await page.evaluate(() => { preview.tab('https://news.example.net'); preview.change({ proxySites:['example.com','reddit.com','x.com'],proxyConfig:{type:'http',host:'proxy.test',port:8080},language:'uk' }); });
    await page.waitForFunction(() => document.getElementById('current-domain').textContent === 'news.example.net');
    if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, 'after-popup.png') });
    await page.evaluate(() => preview.change({ proxyEnabled:false,proxyStatus:{state:'active'} }));
    verify((await page.locator('#status-text').innerText()).includes('Вимкнено') && !await page.locator('#global-toggle').isChecked(),
      'Disabling wins over a stale cached active status');
    await page.evaluate(() => preview.change({proxyStatus:{state:'error',error:'Unable to release proxy'}}));
    verify((await page.locator('#status-text').innerText()).includes('Помилка'), 'A genuine routing error remains visible with the switch off');
    await page.evaluate(() => preview.change({proxyStatus:{state:'disabled'}}));
    if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, 'after-popup-disabled.png') });
    const picker = page.locator('#proxy-picker-trigger'), proxyPanel = page.locator('#proxy-picker-panel');
    const popupFits = () => page.evaluate(() => document.body.scrollHeight <= document.body.clientHeight
      && document.querySelector('.clay-footer').getBoundingClientRect().bottom <= innerHeight);
    const longName = 'Нідерланди · Амстердам · Резервний';
    await page.evaluate(name => {
      const backup = { type:'https', host:'backup.proxy.test', port:8443, username:'private-user', password:'private-pass' };
      return preview.change({ proxyProfiles:[
        { id:'backup', name, config:backup },
        { id:'main', name:'', config:preview.state.proxyConfig }
      ], activeProxyId:'backup', proxyConfig:backup, proxySites:[] });
    }, longName);
    verify(await picker.getAttribute('title')===longName+' · https://backup.proxy.test:8443'
      && await page.locator('#proxy-picker-name').evaluate(el => el.scrollWidth > el.clientWidth && getComputedStyle(el).textOverflow === 'ellipsis'),
      'The popup abbreviates a long selected proxy name and keeps the full name in its tooltip');
    await picker.press('Enter');
    const backupOption = proxyPanel.getByRole('button', { name: /Амстердам/ });
    const mainOption = proxyPanel.getByRole('button', { name: 'http://proxy.test:8080' });
    verify(await backupOption.getAttribute('aria-current')==='true'
      && await backupOption.evaluate(el=>el===document.activeElement)
      && !(await proxyPanel.innerText()).includes('private-'), 'The picker focuses the current proxy and shows addresses without credentials');
    await page.keyboard.press('Escape');
    verify(await proxyPanel.isHidden() && await picker.evaluate(el=>el===document.activeElement), 'Escape closes the proxy list and returns focus');
    await picker.click();
    await page.evaluate(()=>preview.fail('Proxy switch failed. Verify the proxy settings and try again.'));
    await mainOption.click();
    await page.locator('#popup-alert').getByText('Proxy switch failed').waitFor();
    verify(await page.evaluate(()=>preview.state.activeProxyId)==='backup' && await proxyPanel.isHidden()
      && await popupFits(), 'A failed switch shows its error without scrolling the popup or changing the selected proxy');
    await picker.click(); await mainOption.click();
    await page.waitForFunction(()=>document.getElementById('proxy-picker-name').textContent==='http://proxy.test:8080');
    verify(await page.evaluate(()=>preview.state.activeProxyId==='main' && !preview.state.proxyEnabled)
      && await picker.evaluate(el=>el===document.activeElement) && await page.locator('#popup-alert').isHidden()
      && await popupFits(), 'Switching from the popup updates the proxy name without enabling routing or growing the popup');
    const routingToggle = page.locator('#global-toggle');
    await routingToggle.press('Space');
    await page.waitForFunction(()=>window.preview.state.proxyEnabled && !document.getElementById('global-toggle').disabled);
    verify(await routingToggle.isChecked() && await page.locator('#popup-alert').isHidden()
      && await popupFits(), 'Enabling routing updates the switch without adding a banner or scroll');
    await picker.click();
    await page.locator('#lang-toggle').click();
    verify(await proxyPanel.isHidden() && await proxyPanel.locator('h2').textContent()==='Saved proxies', 'Outside interaction closes the picker and the picker is localized');
    await page.evaluate(()=>preview.change({proxyProfiles:[],activeProxyId:null,proxyConfig:null}));
    verify(await picker.innerText()==='Add proxy', 'An empty profile list offers to add a proxy');
    await picker.click();
    verify(await page.evaluate(()=>preview.optionsOpened)===2, 'The popup picker opens settings when there are no saved proxies');
    await page.setViewportSize({width:1366,height:760});
    await page.goto(url + '/options.html');
    await page.evaluate(() => preview.change({
      proxyProfiles: Array.from({length:36}, (_,i) => ({
        id:'profile'+i, name:'Profile '+i, config:{type:'http',host:'server'+i+'.example.com',port:8181}
      })),
      activeProxyId:'profile0'
    }));
    await page.locator('#btn-new-proxy').click();
    const stacked = () => page.evaluate(() => {
      const editor = document.querySelector('#proxy-editor').getBoundingClientRect();
      const list = document.querySelector('#proxy-list-card').getBoundingClientRect();
      return editor.height > 0 && list.top >= editor.bottom && Math.abs(list.width-editor.width) < 1 &&
        document.documentElement.scrollWidth <= innerWidth;
    });
    verify(await stacked(), 'A new profile form sits above the full list of 36 saved servers');
    const lastEdit = page.locator('[data-profile-id="profile35"][data-proxy-action="edit"]');
    await lastEdit.click();
    verify(await page.locator('#proxy-host').inputValue() === 'server35.example.com' &&
      await page.locator('#proxy-editor-title').evaluate(el => el === document.activeElement &&
        el.getBoundingClientRect().top >= 0 && el.getBoundingClientRect().bottom <= innerHeight),
      'Editing the last profile brings its form back into view');
    await page.locator('#btn-close-proxy').click();
    verify(await lastEdit.evaluate(el => el === document.activeElement && el.getBoundingClientRect().bottom <= innerHeight),
      'Closing the editor returns to the last row');
    await lastEdit.click();
    await page.setViewportSize({width:375,height:760});
    verify(await stacked(), 'The saved list stays below the editor on narrow screens');
    await page.goto(url + '/popup.html?storageError=1');
    verify((await page.locator('#status-text').innerText()).includes('Помилка'), 'Storage failure does not pretend the extension is disabled');
    verify(await page.locator('#global-toggle').isDisabled() && await page.locator('#auto-detect-toggle').isDisabled() && await page.locator('#btn-manual-add').isDisabled(), 'Controls stay locked when initial state could not be read');
    await page.goto(url + '/options.html?storageError=1#sites');
    await page.locator('#retry-settings').waitFor();
    verify(await page.locator('#btn-save-sites').isDisabled() && await page.locator('#sites-textarea').evaluate(el=>el.readOnly),'Initial read failure locks the empty sites editor');
    await page.evaluate(()=>history.replaceState(null,'','/options.html#sites'));
    await page.locator('#retry-settings').click();
    verify(await page.locator('#btn-save-sites').isEnabled() && (await page.locator('#sites-textarea').inputValue()).includes('example.com'),'Retry loads the original rules before enabling writes');
    // A committed operation must not be resubmitted after a failed UI read.
    const failNextRead = () => page.evaluate(() => {
      const local = chrome.storage.local;
      const get = local.get;
      local.get = async () => { local.get = get; throw new Error('Read unavailable'); };
    });
    await page.locator('#backup-file').setInputFiles({name:'backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(imported))});
    await page.locator('#backup-preview').waitFor();
    await failNextRead();
    await page.locator('#btn-apply-backup').click();
    await page.locator('#retry-settings').waitFor();
    verify(await page.locator('#backup-preview').isHidden() && await page.locator('#btn-apply-backup').isDisabled(), 'Committed restore immediately consumes the preview');
    await page.evaluate(() => preview.change({proxySites:[...preview.state.proxySites, 'later.test']}));
    await page.locator('#retry-settings').click();
    verify(await page.evaluate(() => preview.messages.filter(m=>m.action==='RESTORE_BACKUP').length === 1 &&
      preview.state.proxySites.includes('later.test')) && (await page.locator('#sites-textarea').inputValue()).includes('later.test'),
      'Retry reads profiles without overwriting newer site edits');
    await page.locator('#tab-link-proxy').click();
    await page.locator('#btn-new-proxy').click();
    await page.locator('#proxy-host').fill('saved.test');
    await page.locator('#proxy-port').fill('8080');
    await failNextRead();
    await page.locator('#btn-save-proxy').click();
    await page.locator('#retry-settings').waitFor();
    verify(await page.locator('#proxy-editor').isHidden(), 'A committed creation closes the new proxy form before refresh');
    await page.locator('#retry-settings').click();
    verify(await page.evaluate(() => preview.messages.filter(m=>m.action==='SAVE_PROXY_CONFIG').length===1 &&
      preview.state.proxyProfiles.filter(p=>p.config.host==='saved.test').length===1),
      'Retrying a read after creating a proxy does not duplicate it');
    await page.goto(url + '/popup.html');
    await page.evaluate(() => {
      preview.change({proxyStatus:{state:'empty'}});
      listeners.forEach(fn => fn({routingStatusFallback:{newValue:{state:'active'}}},'session'));
    });
    verify((await page.locator('#status-text').innerText()).includes('активні'), 'Popup uses verified session status when local status is stale');
    await page.evaluate(() => listeners.forEach(fn => fn({routingStatusFallback:{}},'session')));
    verify(!(await page.locator('#status-text').innerText()).includes('активні'), 'Popup returns to local status after recovery');
    verify(errors.length === 0, 'No JavaScript or CSP errors: ' + errors.join('\n'));
    console.log(JSON.stringify({ checks, passed: checks, errors }, null, 2));
  } finally { if (browser) await browser.close(); await new Promise(resolve => server.close(resolve)); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
