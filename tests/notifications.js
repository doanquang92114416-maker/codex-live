'use strict';
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {webkit}=require('playwright');
const {openServer}=require('../server');
const {sample}=require('./live-fixture');
(async()=>{
  const {store}=sample();
  const app=await openServer({port:0,store});
  const browser=await webkit.launch();
  const errors=[];
  const check=page=>{
    page.setDefaultTimeout(8000);
    page.on('pageerror',e=>errors.push(e.message));
    return page;
  };
  try{
    if(!app.lan.info().available)throw Error('LAN adapter required');
    const pc=check(await browser.newPage({viewport:{width:1360,height:900},locale:'zh-CN'}));
    const base='http://127.0.0.1:'+app.port;
    await pc.goto(base+'/#connect');
    await pc.click('[data-do=tlsGuide]');
    await pc.click('[data-do=startHttps]');
    await pc.waitForSelector('.fingerprint');
    assert.match(await pc.locator('.fingerprint code').textContent(),/^([A-F0-9]{2}:){31}[A-F0-9]{2}$/);
    await pc.click('[data-do=securePair]');
    await pc.waitForSelector('.pairing .qr');
    assert.match(await pc.locator('[data-do=copyUrl]').innerText(),/https:\/\//);
    const pairing=await(await fetch(base+'/api/pairing')).json();
    const url=pairing.links.find(l=>l.secure).href;
    // The fixture issues a new in-memory CA for each run. The strict chain and SAN
    // check is in v3.test.js. This browser context only reaches this test origin.
    const phone=check(await browser.newPage({viewport:{width:390,height:844},hasTouch:true,
      isMobile:true,locale:'zh-CN',ignoreHTTPSErrors:true,userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'}));
    await phone.route('**/*',route=>route.request().url().startsWith(url)?route.continue():route.abort());
    await phone.goto(url);
    await phone.fill('#pin',pairing.pin);
    await phone.tap('#pair-form button');await phone.waitForSelector('#composer');
    assert.ok(await phone.evaluate(()=>window.isSecureContext));
    await phone.tap('header [data-do=settings]');await phone.tap('[data-do=notifications]');
    await phone.tap('[data-do=trust]');
    await phone.waitForSelector('[data-do=trust][aria-checked=true]');
    await phone.waitForSelector('[data-do=install]:visible');
    const task=store.tasks.get((await phone.evaluate(()=>data.id)));
    for(const status of ['running','done','running','error']){
      task.state=status;store.changed(task);
    }
    await phone.tap('#dialog [data-do=close]');
    await phone.tap('header [data-do=settings]');await phone.tap('[data-do=notifications]');
    await phone.waitForSelector('.activity-event');
    assert.equal(await phone.locator('.activity-event').count(),2);
    await phone.waitForSelector('#toast',{state:'hidden'});
    await phone.screenshot({path:'test-results/notifications.png',scale:'css'});
    const target=store.list().find(t=>t.id!==task.id&&!t.archived).id;
    await phone.goto('about:blank');
    await phone.goto(url+'#task='+target);
    await phone.waitForFunction(id=>data.id===id&&focusTask===id,target);
    await phone.tap('header [data-do=settings]');await phone.tap('[data-do=notifications]');
    await phone.locator('.activity-event').first().tap();
    await phone.waitForFunction(id=>data.id===id&&focusTask===id,task.id);
    await phone.tap('header [data-do=settings]');await phone.tap('[data-do=notifications]');
    await phone.waitForSelector('.activity-event');
    for(const [width,height] of [[320,568],[390,844],[844,390]]){
      await phone.setViewportSize({width,height});
      assert.ok(await phone.evaluate(()=>document.getElementById('dialog').scrollWidth<=document.getElementById('dialog').clientWidth+1));
    }
    await pc.reload();await pc.click('[data-do=pair]');
    await pc.click('[data-do=devices]');await pc.click('[data-do=revoke]');await pc.click('[data-do=confirmRevoke]');
    await phone.waitForSelector('#login');
    assert.deepEqual(errors,[]);
    console.log('HTTPS setup, phone pairing, notification screen, recent events, per-device revocation and three layouts verified');
  }finally{await browser.close();app.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
