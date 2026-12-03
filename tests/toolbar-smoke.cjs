/* Real action API and preference UI in an owned, isolated browser profile. */
const {launchExtension}=require('./browser-extension.cjs');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const assert=require('node:assert/strict');
const {setTimeout: delay}=require('node:timers/promises');
async function waitForBadge(read, predicate) {
  const deadline=Date.now()+5000;
  let view;
  do {
    view=await read();
    if (predicate(view)) return view;
    await delay(50);
  } while (Date.now()<deadline);
  throw new Error('Toolbar did not update: '+JSON.stringify(view));
}
async function main(){
  const profile=fs.mkdtempSync(path.join(os.tmpdir(),'surfflow-toolbar-'));
  let app,checks=0;
  const errors=[],evidence=[];
  const verify=(value,name)=>{assert.ok(value,name);checks++;evidence.push(name);};
  const attach=()=>{
    app.page.on('pageerror',e=>errors.push(e.message));
    app.worker.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  };
  const badge=()=>app.page.evaluate(async()=>({text:await chrome.action.getBadgeText({}),color:await chrome.action.getBadgeBackgroundColor({}),title:await chrome.action.getTitle({})}));
  const policy=()=>app.page.evaluate(()=>new Promise(resolve=>chrome.proxy.settings.get({incognito:false},resolve)));
  try{
    app=await launchExtension(profile);attach();
    verify((await badge()).text==='','Fresh disabled extension has no active marker');
    verify((await app.send({action:'REPLACE_SITES',sites:Array.from({length:17},(_,i)=>'site'+i+'.test')})).success,'Seventeen rules saved');
    verify((await app.send({action:'SET_PROXY_ENABLED',enabled:true})).success,'Saved routing enabled');
    const active=await badge();
    verify(active.text==='17','Counter shows the actual rule total');
    verify(JSON.stringify(active.color)==='[16,185,129,255]','Counter uses the original mint palette');
    verify(active.title.includes('17'),'Accessible toolbar title includes the full count');
    const before=await policy();
    await app.page.locator('#badge-display-status').check();
    await app.page.waitForFunction(()=>!document.getElementById('badge-display-status').disabled);
    verify((await badge()).text==='','Status mode removes the text badge');
    verify(JSON.stringify(await policy())===JSON.stringify(before),'Changing presentation leaves effective proxy policy unchanged');
    const icons=await app.worker.evaluate(async()=>{
      const images=await SurfFlowToolbar.activeIcons();
      return Object.fromEntries(Object.entries(images).map(([size,image])=>[size,{width:image.width,height:image.height,pixel:Array.from(image.data.slice((Math.floor(image.height*12.5/16)*image.width+Math.floor(image.width*12.5/16))*4,(Math.floor(image.height*12.5/16)*image.width+Math.floor(image.width*12.5/16))*4+4))}]));
    });
    verify(Object.keys(icons).join(',')==='16,24,32,48','Status icon provides four device scales');
    verify(Object.values(icons).every(image=>JSON.stringify(image.pixel)==='[16,185,129,255]'),'Actual canvas icons contain a mint status dot');
    if(process.env.SCREENSHOT_DIR){
      fs.mkdirSync(process.env.SCREENSHOT_DIR,{recursive:true});
      await app.page.evaluate(()=>document.fonts.ready);
      await app.page.setViewportSize({width:1280,height:800});
      await app.page.locator('.toolbar-card').screenshot({path:path.join(process.env.SCREENSHOT_DIR,'real-toolbar-settings.png')});
      await app.page.setViewportSize({width:375,height:800});
      verify(await app.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Real badge preferences fit narrow settings');
      await app.page.locator('.toolbar-card').screenshot({path:path.join(process.env.SCREENSHOT_DIR,'real-toolbar-settings-narrow.png')});
      for(const size of [16,32]){
        const bytes=await app.worker.evaluate(async size=>{
          const image=(await SurfFlowToolbar.activeIcons())[size],canvas=new OffscreenCanvas(size,size);
          canvas.getContext('2d').putImageData(image,0,0);
          return Array.from(new Uint8Array(await (await canvas.convertToBlob({type:'image/png'})).arrayBuffer()));
        },size);
        fs.writeFileSync(path.join(process.env.SCREENSHOT_DIR,'actual-toolbar-status-'+size+'.png'),Buffer.from(bytes));
      }
    }
    await app.context.close();app=await launchExtension(profile);attach();
    verify(await app.page.locator('#badge-display-status').isChecked(),'Choice persists after browser restart');
    verify((await badge()).text==='','Restart restores status mode without ON');
    await app.page.locator('#lang-toggle-options').click();
    await app.worker.evaluate(()=>operationQueue);
    verify((await badge()).title.includes('Sites: 17'),'Toolbar title follows the chosen language');
    await app.page.locator('#badge-display-count').check();
    await app.page.waitForFunction(()=>!document.getElementById('badge-display-count').disabled);
    verify((await badge()).text==='17','Counter mode can be restored from the real settings page');
    await app.send({action:'ADD_SITE',domain:'new.test'});
    verify((await badge()).text==='18','Counter follows a new rule');
    await app.send({action:'REMOVE_SITE',domain:'new.test'});
    verify((await badge()).text==='17','Counter follows deletion');
    const competingPath=path.join(profile,'competing-extension');
    fs.mkdirSync(competingPath);
    fs.writeFileSync(path.join(competingPath,'manifest.json'),JSON.stringify({manifest_version:3,name:'Test proxy owner',version:'1.0',permissions:['proxy']}));
    fs.writeFileSync(path.join(competingPath,'control.html'),'<!doctype html><title>Test proxy owner</title>');
    const competitor=await app.browserSession.send('Extensions.loadUnpacked',{path:competingPath});
    const controlPage=await app.context.newPage();
    await controlPage.goto('chrome-extension://'+competitor.id+'/control.html');
    await controlPage.evaluate(()=>chrome.proxy.settings.set({scope:'regular',value:{mode:'direct'}}));
    await waitForBadge(badge,view=>view.text==='!');
    verify((await policy()).levelOfControl==='controlled_by_other_extensions','Another extension actually owns the browser proxy');
    verify((await badge()).text==='!','Loss of actual proxy control takes precedence over the counter');
    await app.send({action:'SET_BADGE_DISPLAY',display:'status'});
    verify((await badge()).text==='!','Error remains visible in status-only mode');
    verify(JSON.stringify((await badge()).color)==='[244,63,94,255]','Error uses the original rose color');
    await controlPage.evaluate(()=>chrome.proxy.settings.clear({scope:'regular'}));
    await waitForBadge(badge,view=>view.title.includes('Proxy routes active'));
    verify((await policy()).value.pacScript.data===before.value.pacScript.data && (await badge()).text==='','Releasing competing control restores the saved PAC and status-only badge');
    await app.send({action:'SET_PROXY_ENABLED',enabled:false});
    verify((await badge()).text==='','Disabling removes the error badge and active indicator');
    verify(errors.length===0,'No extension/CSP errors in the checked toolbar scenarios');
    const result={version:await app.worker.evaluate(()=>chrome.runtime.getManifest().version),checks,passed:checks,errors,evidence,actualIconScales:icons};
    if(process.env.TOOLBAR_REPORT)fs.writeFileSync(process.env.TOOLBAR_REPORT,JSON.stringify(result,null,2)+'\n');
    console.log(JSON.stringify({version:result.version,checks,passed:checks,errors},null,2));
  }finally{
    if(app)await app.context.close();
    if(path.dirname(profile)!==path.resolve(os.tmpdir())||!path.basename(profile).startsWith('surfflow-toolbar-'))throw new Error('Unexpected toolbar test path');
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:10,retryDelay:100});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
