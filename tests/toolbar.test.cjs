const {test} = require('node:test');
const assert = require('node:assert/strict');
const Toolbar = require('../src/background/toolbar.js');
const {createHarness,settle} = require('./harness.cjs');

test('Count and status modes describe routing without ON or a false health promise', () => {
  const count=Toolbar.model({state:'active',count:17,display:'count',language:'en'});
  assert.equal(count.text,'17'); assert.equal(count.color,'#10b981'); assert.equal(count.activeDot,false);
  const status=Toolbar.model({state:'active',count:17,display:'status',language:'uk'});
  assert.equal(status.text,''); assert.equal(status.activeDot,true);
  assert.match(status.title,/Маршрути через проксі активні.*17/);
  assert.equal(Toolbar.model({state:'active',count:1000}).text,'999+');
  assert.match(Toolbar.model({state:'active',count:1000}).title,/1000/);
  assert.equal(Toolbar.model({state:'active',count:3,display:'corrupt'}).text,'3');
});
test('Errors take precedence over either display mode and disabled icons lose the active dot', () => {
  for(const display of ['count','status']) {
    const error=Toolbar.model({state:'error',count:17,display});
    assert.equal(error.text,'!'); assert.equal(error.activeDot,false); assert.equal(error.color,'#f43f5e');
    const disabled=Toolbar.model({state:'disabled',count:17,display});
    assert.equal(disabled.text,''); assert.equal(disabled.activeDot,false);
  }
  assert.equal(Toolbar.model({state:'empty',count:0,display:'count'}).text,'0');
  assert.equal(Toolbar.model({state:'empty',count:0,display:'status'}).activeDot,false);
});
test('Status rendering uses an icon overlay and an empty text badge', async () => {
  const calls=[],images={16:{width:16,height:16}};
  const action=Object.fromEntries(['setIcon','setBadgeText','setBadgeBackgroundColor','setTitle'].map(method=>[method,async value=>calls.push({method,...value})]));
  await Toolbar.render(Toolbar.model({state:'active',count:2,display:'status'}),action,async()=>images);
  assert.equal(calls.find(c=>c.method==='setIcon').imageData,images);
  assert.equal(calls.find(c=>c.method==='setBadgeText').text,'');
  await Toolbar.render(Toolbar.model({state:'disabled'}),action);
  assert.equal(calls.filter(c=>c.method==='setIcon').at(-1).path[16],'icons/icon16.png');
});
test('An unavailable icon retains an honest active marker rather than breaking routing', async () => {
  const calls=[];
  const action=Object.fromEntries(['setIcon','setBadgeText','setBadgeBackgroundColor','setTitle'].map(method=>[method,async value=>calls.push({method,...value})]));
  await Toolbar.render(Toolbar.model({state:'active',display:'status'}),action,async()=>{throw new Error('decode failed');});
  assert.equal(calls.find(c=>c.method==='setBadgeText').text,'●');
  assert.match(calls.find(c=>c.method==='setTitle').title,/Маршрути через проксі активні/);
});
test('The badge preference persists without reapplying or clearing proxy settings', async () => {
  const h=await createHarness(),before=structuredClone(h.effective),calls=h.calls.length;
  assert.equal(h.state.badgeDisplay,'count'); assert.equal(h.badges.at(-1),'1');
  assert.equal((await h.message({action:'SET_BADGE_DISPLAY',display:'status'})).success,true);
  await settle(); assert.equal(h.state.badgeDisplay,'status'); assert.equal(h.calls.length,calls); assert.deepEqual(h.effective,before);
  assert.equal((await h.message({action:'SET_BADGE_DISPLAY',display:'count'})).success,true);
  await settle(); assert.equal(h.badges.at(-1),'1'); assert.equal(h.calls.length,calls);
  for(const display of [null,'ON',true,{}]) assert.equal((await h.message({action:'SET_BADGE_DISPLAY',display})).success,false);
  assert.equal(h.state.badgeDisplay,'count');
});
test('Counters follow normalized rules and vanish when routing is disabled', async () => {
  const h=await createHarness();
  await h.message({action:'ADD_SITE',domain:'two.test'}); assert.equal(h.badges.at(-1),'2');
  await h.message({action:'REMOVE_SITE',domain:'two.test'}); assert.equal(h.badges.at(-1),'1');
  await h.message({action:'REPLACE_SITES',sites:[]}); assert.equal(h.badges.at(-1),'0');
  await h.message({action:'SET_PROXY_ENABLED',enabled:false}); assert.equal(h.badges.at(-1),'');
});
test('A failed badge-preference save keeps the prior selection and proxy state', async () => {
  const h=await createHarness(),before=structuredClone(h.effective),calls=h.calls.length;
  h.control.failStorage=true;
  assert.equal((await h.message({action:'SET_BADGE_DISPLAY',display:'status'})).success,false);
  assert.equal(h.state.badgeDisplay,'count'); assert.deepEqual(h.effective,before); assert.equal(h.calls.length,calls);
});
