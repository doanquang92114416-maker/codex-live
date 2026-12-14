'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {webkit}=require('playwright');
const {sample}=require('./live-fixture');
const {openServer}=require('../server');

(async()=>{
  const {store,events}=sample();
  const server=await openServer({port:0,interfaces:[],store});
  const browser=await webkit.launch();
  const p=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'zh-CN'});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(6500);
  const text='未发送的图文草稿';
  const photos=['night.jpg','icon-192.png'].map(name=>({name,mimeType:name.endsWith('png')?'image/png':'image/jpeg',buffer:fs.readFileSync('assets/'+name)}));
  const ready=()=>p.waitForFunction(()=>document.querySelectorAll('#draft-images img').length===2&&
    [...document.querySelectorAll('#draft-images img')].every(i=>i.naturalWidth>0));
  const submits=()=>events.filter(e=>e.method==='thread/start').length;
  try{
    await p.goto('http://127.0.0.1:'+server.port+'/');
    await p.tap('#new');await p.fill('#prompt',text);
    await p.tap('#persistent');await p.tap('#fast');
    await p.setInputFiles('#photo-files',photos);
    await ready();
    await p.evaluate(()=>writing.saving);
    await p.reload();await ready();
    assert.equal(await p.inputValue('#prompt'),text);
    assert.equal(await p.getAttribute('#persistent','aria-pressed'),'true');
    assert.equal(await p.getAttribute('#fast','aria-pressed'),'true');
    const lost=async route=>{
      const r=await route.fetch();
      assert.equal(r.status(),200);
      await route.abort('failed');
    };
    // WebKit route.fetch cannot replay a multipart body backed by Blob URLs.
    // Drop this response after the browser's real upload has completed.
    await p.evaluate(()=>{
      const original=submitMessage;
      submitMessage=async(...args)=>{
        submitMessage=original;
        const response=await original(...args);
        if(response.status!==200)return response;
        throw new TypeError('lost response');
      };
    });
    await p.tap('#send');
    await p.waitForSelector('#interrupt');
    assert.equal(submits(),1);
    const turn=events.find(e=>e.method==='turn/start');
    assert.deepEqual(turn.p.input.map(i=>i.type),['text','image','image']);
    assert.equal(turn.p.input[0].text,text);
    assert.equal(await p.inputValue('#prompt'),'');
    assert.equal(await p.locator('#draft-images img').count(),0);
    console.log('Text, both image files and settings survived reload. Lost success reply recovered without a second task.');
    await p.tap('#new');await p.fill('#prompt','模拟发送后立即关闭页面');
    await p.route('**/api/receipt*',r=>r.abort());
    await p.route('**/api/send',lost,{times:1});
    await p.tap('#send');await p.waitForSelector('#receipt-note');
    await p.unroute('**/api/receipt*');
    await p.reload();await p.waitForSelector('#interrupt');
    assert.equal(submits(),2);
    await p.tap('#new');await p.fill('#prompt','电脑没有接收到这一条');
    let original;
    await p.route('**/api/send',route=>{original=route.request().postDataJSON().requestId;return route.abort();},{times:1});
    await p.tap('#send');await p.waitForSelector('#send:enabled');
    assert.equal(await p.inputValue('#prompt'),'电脑没有接收到这一条');
    await p.tap('#send');await p.waitForSelector('#interrupt');
    assert.equal(submits(),3);
    assert.equal(events.filter(e=>e.method==='turn/start').at(-1).p.clientUserMessageId,original);
    assert.equal(await p.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('live-v3-draft/')).length),0);
    assert.deepEqual(errors,[]);
    console.log('Reload during reconciliation, retry identity and draft deletion verified.');
  }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
