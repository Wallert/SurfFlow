const {test}=require('node:test');
const assert=require('node:assert/strict');
const Core=require('../src/shared/common.js');
const {createHarness}=require('./harness.cjs');
const backup=()=>Core.createBackup({proxyConfig:{type:'http',host:'new.proxy',port:3128,username:'private-user',password:'private-password'},proxySites:['WWW.EXAMPLE.COM.','other.test']});
test('Backup preview and restore reject malformed ports and direct-only sites without changing settings', async () => {
  const h = await createHarness();
  const before = structuredClone(h.state);
  for (const version of [1, 2]) {
    const source = version === 1 ? backup() : Core.createBackup(h.state);
    for (const port of [true, [8080], '1e3', '8080', 1.5, 0, 65536]) {
      const value = structuredClone(source);
      const config = version === 1 ? value.settings.proxyConfig : value.settings.proxyProfiles[0].config;
      config.port = port;
      for (const action of ['CHECK_BACKUP_SPACE', 'RESTORE_BACKUP']) {
        assert.equal((await h.message({ action, backup: value })).success, false);
      }
    }
    source.settings.proxySites.push('app.localhost');
    assert.throws(() => Core.parseBackup(source), /directly/);
  }
  assert.deepEqual(h.state, before);
});
test('Backups exclude credentials and normalize all saved domains',()=>{
  const value=backup(); assert.deepEqual(value.settings.proxySites,['example.com','other.test']);
  assert.deepEqual(value.settings.proxyConfig,{type:'http',host:'new.proxy',port:3128});
  assert.ok(!JSON.stringify(value).includes('private-')); assert.equal(Core.parseBackup(value).proxyConfig.password,'');
});
test('Both backup versions require string host, type and domain entries before preview or restore', async () => {
  const h = await createHarness();
  const before = structuredClone(h.state);
  for (const source of [backup(), Core.createBackup(h.state)]) {
    for (const changes of [{ host: true }, { host: ['proxy.test'] }, { host: 123 }, { type: ['http'] },
      { proxySites: ['ok.test', ['sample.example']] }, { proxySites: [1234] }]) {
      const value = structuredClone(source);
      const config = value.version === 1 ? value.settings.proxyConfig : value.settings.proxyProfiles[0].config;
      if ('proxySites' in changes) value.settings.proxySites = changes.proxySites;
      else Object.assign(config, changes);
      for (const action of ['CHECK_BACKUP_SPACE', 'RESTORE_BACKUP']) {
        assert.equal((await h.message({ action, backup: value })).success, false);
        assert.deepEqual(h.state, before);
      }
    }
  }
});
test('Malformed or credential-bearing backups cannot silently clear settings',()=>{
  for(const value of [null,{}, {...backup(),version:2}, {...backup(),settings:{proxyConfig:false,proxySites:[]}}, {...backup(),settings:{proxyConfig:null,proxySites:['bad/domain']}}, {...backup(),settings:{proxyConfig:{type:'http',host:'new.proxy',port:80,password:'secret'},proxySites:[]}}]) assert.throws(()=>Core.parseBackup(value));
});
test('Backup preview and application use the quota of the projected UTF-8 browser storage',async()=>{
  const h=await createHarness({language:'uk',proxySites:Array.from({length:100},(_,i)=>'prior-'+i+'.test')});
  const value=backup();
  const converted=Core.createBackup(Core.parseBackup(value));
  converted.settings.proxyProfiles[0].name='Київ';
  const projected={...h.state,...Core.parseBackup(converted),proxyEnabled:false,proxyStatus:{state:'disabled', error:''}};
  const projectedBytes=Object.entries(projected)
    .reduce((total,[key,item])=>total+Buffer.byteLength(key)+Buffer.byteLength(JSON.stringify(item)),0);
  h.chrome.storage.local.QUOTA_BYTES=projectedBytes-1;
  const sites=[...h.state.proxySites];
  for (const action of ['CHECK_BACKUP_SPACE','RESTORE_BACKUP']) {
    assert.equal((await h.message({action,backup:converted})).code,'BACKUP_QUOTA');
    assert.deepEqual(h.state.proxySites,sites);
  }
  h.chrome.storage.local.QUOTA_BYTES=projectedBytes;
  assert.equal((await h.message({action:'CHECK_BACKUP_SPACE',backup:converted})).success,true);
  assert.equal((await h.message({action:'RESTORE_BACKUP',backup:converted})).success,true);
});
test('Restoring a valid backup is atomic and leaves the extension disabled',async()=>{
  const h=await createHarness(); assert.equal((await h.message({action:'RESTORE_BACKUP',backup:backup()})).success,true);
  assert.equal(h.state.proxyEnabled,false); assert.equal(h.state.proxyConfig.host,'new.proxy'); assert.equal(h.state.proxyConfig.username,''); assert.deepEqual(h.state.proxySites,['example.com','other.test']); assert.equal(h.effective.value.mode,'direct');
});
test('Failed backup application rolls back proxy, list and enable state',async()=>{
  const h=await createHarness(),before=structuredClone({proxyConfig:h.state.proxyConfig,proxySites:h.state.proxySites,proxyEnabled:h.state.proxyEnabled}); h.control.failClear=1;
  assert.equal((await h.message({action:'RESTORE_BACKUP',backup:backup()})).success,false);
  for(const key of Object.keys(before)) assert.deepEqual(h.state[key],before[key]);
});
test('Diagnostic history records result and endpoint without credentials',async()=>{
  const h=await createHarness({proxySites:['cloudflare.com']}); assert.equal((await h.message({action:'TEST_PROXY',config:h.state.proxyConfig})).success,true);
  assert.equal(h.state.proxyLastTest.state,'success'); assert.ok(Number.isFinite(h.state.proxyLastTest.checkedAt)); assert.ok(!JSON.stringify(h.state.proxyLastTest).includes('secret'));
  h.control.fetch=async()=>{throw new Error('offline');}; assert.equal((await h.message({action:'TEST_PROXY',config:h.state.proxyConfig})).success,false); assert.equal(h.state.proxyLastTest.state,'error'); assert.equal(h.state.proxyLastTest.error,'offline');
});
test('Fresh worker marks an unfinished diagnostic as interrupted',async()=>{
  const h=await createHarness({proxyLastTest:{state:'pending',checkedAt:1,endpoint:{type:'http',host:'saved.proxy',port:8080}}}); assert.equal(h.state.proxyLastTest.state,'interrupted');
});
test('Multi-proxy backups retain names and selection and exclude credentials from every profile', async () => {
  const h = await createHarness();
  const added = await h.message({
    action: 'SAVE_PROXY_CONFIG', profileId: null, name: 'Berlin',
    config: { type: 'https', host: 'berlin.proxy', port: 8443, username: 'other-user', password: 'other-password' }
  });
  await h.message({ action: 'ACTIVATE_PROXY_PROFILE', profileId: added.profileId });
  const value = Core.createBackup(h.state);
  assert.equal(value.version, 2);
  assert.equal(value.settings.activeProxyId, added.profileId);
  assert.equal(value.settings.proxyProfiles.length, 2);
  for (const profile of value.settings.proxyProfiles) {
    assert.deepEqual(Object.keys(profile.config), ['type', 'host', 'port']);
  }
  const next = await createHarness();
  assert.equal((await next.message({ action: 'RESTORE_BACKUP', backup: value })).success, true);
  assert.equal(next.state.proxyEnabled, false);
  assert.equal(next.state.proxyProfiles.find(profile => profile.id === next.state.activeProxyId).name, 'Berlin');
  assert.equal(next.state.proxyConfig.host, 'berlin.proxy');
  assert.equal(next.state.proxyConfig.username, '');
  const invalid = structuredClone(value);
  invalid.settings.proxyProfiles[0].config.password = 'forbidden';
  assert.throws(() => Core.parseBackup(invalid), /credentials/);
  invalid.settings.proxyProfiles[0].config = value.settings.proxyProfiles[0].config;
  invalid.settings.activeProxyId = 'unknown-id';
  assert.throws(() => Core.parseBackup(invalid), /Invalid backup format/);
});
test('Successful diagnostics record the exit country and omit the exit IP', async () => {
  const config = { type: 'socks5', host: '127.0.0.1', port: 1080 };
  const h = await createHarness({proxySites:['cloudflare.com'],proxyConfig:config});
  for (const [field, expected] of [['loc=DE', 'DE'], ['loc=XX', null], ['loc=T1', null], ['loc=USA', null], ['', null]]) {
    h.control.fetch = async () => ({ ok: true, text: async () => 'ip=203.0.113.7\r\ncolo=BRU\r\n' + field + '\r\n' });
    const result = await h.message({ action: 'TEST_PROXY', config });
    assert.deepEqual(result, { success: true, country: expected });
    assert.equal(h.state.proxyLastTest.country, expected);
    assert.ok(!JSON.stringify(h.state.proxyLastTest).includes('203.0.113.7'));
  }
});
