const {webkit}=require('playwright');
const {sample}=require('./live-fixture');
const {openServer}=require('../server');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {setTimeout:pause}=require('node:timers/promises');

(async()=>{
 fs.mkdirSync('test-results',{recursive:true});
 const {store,writerClients,events,records,entry}=sample();
 const app=await openServer({port:0,store});
 const browser=await webkit.launch();
 try{
  const pairing=await (await fetch('http://127.0.0.1:'+app.port+'/api/pairing')).json();
  const phone=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2,colorScheme:'light',locale:'zh-CN'});
  const errors=[];
  phone.on('pageerror',e=>{errors.push(e.message);console.log(e.message);});
  phone.setDefaultTimeout(4500);
  const capture=async(name)=>{
    await pause(150);
    await phone.screenshot({path:'test-results/'+name+'.png',animations:'disabled',scale:'css'});
  };
  const checkWidth=async()=>assert.ok(await phone.evaluate(()=>['body','#shell','#scroll','#composer'].every(s=>{
    const el=document.querySelector(s);return el.scrollWidth<=el.clientWidth+1;
  })));
  await phone.goto(pairing.links[0].href);
  await phone.fill('#pin',pairing.pin);
  await phone.tap('#pair-form button');
  await phone.waitForSelector('#composer');
  await checkWidth();await capture('chat');
  const image=path.resolve('assets/night.jpg');
  records.push(
    entry('userMessage',{content:[{type:'text',text:'看一下这张图在手机上的效果。'},{type:'localImage',path:image}]}),
    entry('reasoning',{summary:['正在检查图片比例。','接着核对小屏下的预览尺寸。']}),
    entry('commandExecution',{command:'npm test',durationMs:437,exitCode:0,commandActions:[{type:'read',path:'mobile.css'}]}),
    entry('imageView',{path:pathToFileURL(image).href}),
    entry('agentMessage',{text:'已保留原图，点开可以放大。\n\n![背景图片](assets/night.jpg)'})
  );
  const task=store.tasks.get((await phone.evaluate(()=>data.id)));
  await store.hydrate(task,true);
  await phone.waitForSelector('.answer .photo');
  await phone.waitForFunction(()=>[...document.querySelectorAll('.photo img')].length===3&&
    [...document.querySelectorAll('.photo img')].every(i=>i.naturalWidth>0));
  await phone.getByText('接着核对小屏下的预览尺寸。').waitFor();
  assert.ok(await phone.locator('.tools').last().evaluate(d=>d.open));
  await checkWidth();await capture('detail');
  await phone.tap('.answer .photo');
  await phone.waitForSelector('#viewer[open]');
  await phone.waitForFunction(()=>document.querySelector('#photo-stage img')?.naturalHeight>0);
  assert.equal(await phone.locator('#viewer-count').innerText(),'1 / 1');
  await capture('photo');
  await phone.tap('#zoom-photo');
  assert.ok(await phone.locator('#photo-stage').evaluate(n=>n.scrollWidth>n.clientWidth));
  await phone.tap('[data-do=closePhoto]');
  await phone.tap('.actions [data-do=settings]');
  await phone.tap('[data-do=review]');
  assert.equal(await phone.locator('#review-body article').count(),2);
  await phone.tap('[data-do=reviewPhotos]');
  assert.equal(await phone.locator('.photo-grid .photo').count(),2);
  await phone.tap('.photo-grid .photo >> nth=0');
  await phone.waitForSelector('#viewer[open]');
  assert.equal(await phone.locator('#viewer-count').innerText(),'1 / 2');
  await phone.tap('[data-do=closePhoto]');
  await phone.tap('#dialog [data-do=close]');
  await phone.evaluate(()=>{window.initialImage=document.querySelector('.answer .photo img');});
  records.at(-1).item.text+='\n\n预览已更新。';
  await store.hydrate(task,true);
  await phone.getByText('预览已更新。').waitFor();
  assert.ok(await phone.evaluate(()=>window.initialImage===document.querySelector('.answer .photo img')));
  await phone.setViewportSize({width:320,height:568});await checkWidth();
  await phone.setViewportSize({width:390,height:844});
  console.log('Uploaded, viewed and inline images decoded, zoom & navigation, summary sections, incremental redraw verified');
  const photos=['chat','detail','photo'].map(name=>pathToFileURL(path.resolve('test-results',name+'.png')).href);
  const mediaRequests=[];
  phone.on('request',req=>{if(req.url().includes('/api/media/'))mediaRequests.push(req.url());});
  const includeViews=()=>photos.map(file=>entry('imageView',{path:file}));
  records.push(
    entry('userMessage',{content:[{type:'text',text:'帮我对照这三个页面的显示效果。'}]}),
    entry('agentMessage',{text:'我会检查对话、图片和全屏预览。',phase:'commentary'}),
    ...includeViews(),
    entry('agentMessage',{text:'三张截图均已载入。轻点任意缩略图，就能放大查看。',phase:'final_answer'})
  );
  await store.hydrate(task,true);
  const strip=phone.locator('.image-set').last();
  await strip.getByText('已查看 3 张图像').waitFor();
  await phone.waitForFunction(()=>[...document.querySelectorAll('.image-set:last-of-type img')].filter(i=>i.naturalWidth>0).length>=3);
  await checkWidth();await capture('thumbnail-strip');
  const dims=await strip.locator('img').evaluateAll(images=>images.map(i=>[i.offsetWidth,i.offsetHeight,i.naturalWidth,i.naturalHeight]));
  assert.equal(dims.length,3);
  for(const [w,h] of dims){
    assert.ok(Math.abs(w/h-390/844)<.025,'Proportion '+w+'/'+h);
    assert.equal(h,80);
  }
  assert.ok(mediaRequests.length>=3);
  assert.ok(mediaRequests.every(url=>url.endsWith('?thumb=1')));
  console.log('Thumbnail dimensions',dims);
  await strip.locator('summary').tap();
  assert.ok(!await strip.locator('.gallery').isVisible());
  await strip.locator('summary').tap();
  const clicked=await strip.locator('img').nth(1).getAttribute('data-src');
  await strip.locator('.photo').nth(1).tap();
  await phone.waitForFunction(()=>document.querySelector('#photo-stage img')?.naturalHeight===844);
  assert.equal(await phone.locator('#photo-stage img').getAttribute('src'),clicked);
  assert.equal(await phone.locator('#viewer-count').innerText(),'2 / 3');
  await capture('thumbnail-open');
  await phone.tap('[data-do=prevPhoto]');
  assert.equal(await phone.locator('#viewer-count').innerText(),'1 / 3');
  await phone.locator('#photo-stage').evaluate(s=>{
    for(const [kind,x] of [['touchstart',260],['touchend',50]]){
      const e=new Event(kind,{cancelable:true,bubbles:true});
      const p={clientX:x,clientY:210};
      Object.assign(e,{touches:kind==='touchstart'?[p]:[],changedTouches:[p]});s.dispatchEvent(e);
    }
  });
  assert.equal(await phone.locator('#viewer-count').innerText(),'2 / 3');
  await phone.tap('[data-do=nextPhoto]');
  assert.equal(await phone.locator('#viewer-count').innerText(),'3 / 3');
  await phone.tap('[data-do=closePhoto]');
  await phone.setViewportSize({width:320,height:568});
  await checkWidth();
  const iconView=()=>entry('imageView',{path:path.resolve('assets/icon-192.png')});
  records.push(...Array.from({length:7},iconView));
  await store.hydrate(task,true);
  const wide=phone.locator('.image-set .gallery').last();
  await phone.waitForFunction(()=>[...document.querySelectorAll('.image-set .gallery')].at(-1)?.scrollWidth>520);
  const position=await wide.evaluate(el=>{
    window.firstPhoto=el.querySelector('img');
    el.scrollLeft=215;
    return el.scrollLeft;
  });
  assert.ok(position>0);
  records.push(iconView());
  await store.hydrate(task,true);
  await phone.getByText('已查看 8 张图像').waitFor();
  assert.ok(await wide.evaluate((el,x)=>el.querySelector('img')===window.firstPhoto&&el.scrollLeft===x,position));
  await checkWidth();
  await phone.setViewportSize({width:390,height:844});
  console.log('Compact strip, no eager original requests, exact selected original, swipe, preserved scroll and close verified');
  await phone.tap('#open-nav');await pause(240);await capture('workspaces');
  await phone.selectOption('#scope',{label:'设计实验室'});
  assert.equal(await phone.locator('.task').count(),2);
  await phone.tap('[data-filter=archive]');
  assert.equal(await phone.locator('.task').count(),1);
  await phone.tap('[data-filter=all]');
  await phone.tap('.create');
  await phone.waitForSelector('#welcome');
  await capture('create');
  assert.equal(await phone.locator('#target-name').textContent(),'设计实验室');
  await phone.tap('#model-choice');
  await phone.selectOption('#models','test');
  await phone.selectOption('#efforts','low');
  await phone.tap('[data-do=pickModel]');
  const ms=await phone.evaluate(async()=>{
    const field=document.querySelector('#prompt');
    const start=performance.now();
    field.value='检查项目里的首页布局';
    field.dispatchEvent(new Event('input'));
    await new Promise(requestAnimationFrame);
    return performance.now()-start;
  });
  await phone.tap('#send');
  await phone.waitForSelector('#interrupt');
  assert.equal(events.find(e=>e.method==='thread/start').p.projectId,'p2');
  assert.equal(events.find(e=>e.method==='turn/start').p.effort,'low');
  await phone.waitForSelector('.question');
  const peer=writerClients[0];
  await pause(250);
  const stamp=Date.now();
  peer.delta('我会先检查');
  await phone.locator('#live-output').getByText('我会先检查').waitFor();
  const time=Date.now()-stamp;
  console.log('WebKit input→next frame',ms.toFixed(1),'ms. First simulated delta→DOM',time,'ms.');
  for(let i=0;i<160;i++)peer.delta('流');
  await phone.waitForFunction(()=>document.querySelector('.fragment span')?.textContent.length===165);
  peer.emit('notification','item/completed',{threadId:peer.id,item:{id:'test-reply',type:'agentMessage',text:'我会先检查当前布局。',phase:'commentary'}});
  await phone.waitForSelector('.progress');
  await phone.waitForSelector('#live-output',{state:'hidden'});
  await phone.fill('#prompt','再加一个要求');
  await phone.tap('#send');
  await phone.waitForSelector('#toast');
  assert.equal(events.filter(e=>e.method==='turn/steer').length,1);
  await phone.tap('#delivery');await phone.fill('#prompt','下一条指令');await phone.tap('#send');
  await phone.getByText('已加入 Codex 队列').waitFor();
  assert.equal(events.filter(e=>e.method==='thread/queue/add').length,1);
  await phone.tap('#interrupt');await phone.tap('[data-do=cancelTurn]');
  await phone.waitForSelector('[data-state=stopped]');
  await phone.tap('#open-nav');await phone.tap('.task.done >> nth=0');
  await phone.waitForSelector('.answer');
  await phone.fill('#prompt','继续对话');await phone.tap('#send');
  await phone.waitForSelector('#interrupt');
  assert.equal(events.filter(e=>e.method==='thread/resume').length,1);
  await phone.setViewportSize({width:320,height:568});await checkWidth();
  await phone.setViewportSize({width:844,height:390});await checkWidth();
  await phone.tap('#open-nav');await phone.waitForSelector('#nav');
  assert.deepEqual(errors,[]);
  console.log('Paired iPhone view, workspace selector, new task, resume, 161 streamed chunks, steer, queue and interrupt passed');
 }finally{await browser.close();app.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
