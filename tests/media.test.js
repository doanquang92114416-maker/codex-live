'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const {pathToFileURL}=require('node:url');
const {openServer}=require('../server');
const {sample}=require('./live-fixture');
const {MediaIndex}=require('../media');
const {projectItem}=require('../live');
const {Task}=require('../tasks');
const file=path.resolve('assets/icon-192.png');
const bytes=fs.readFileSync(file);
const url=pathToFileURL(file).href;

test('attached, viewed, generated, Markdown and tool images are available only to paired devices',async t=>{
  const {store,records,entry}=sample();
  const inline=bytes.toString('base64');
  records.push(
    entry('userMessage',{content:[{type:'text',text:'# Files mentioned by the user:\n\n## private-location\n# My request:\n检查一下'},
      {type:'localImage',path:file},{type:'image',url:'data:image/png;base64,'+inline}]}),
    entry('imageView',{path:url}),
    entry('imageGeneration',{result:inline}),
    entry('mcpToolCall',{tool:'preview',result:{content:[{type:'image',data:inline},{type:'text',text:'never-expose'}]}}),
    entry('dynamicToolCall',{tool:'preview',contentItems:[{type:'inputImage',imageUrl:'data:image/png;base64,'+inline}]}),
    entry('agentMessage',{text:'![预览]('+url+')\n![本地图片](assets/night.jpg)\n![无效](../outside.jpg)'}),
    entry('userMessage',{content:[{type:'image',fileId:'never-expose'}]})
  );
  const app=await openServer({store,port:0});
  t.after(()=>app.close());
  const base='http://127.0.0.1:'+app.port;
  const view=await (await fetch(base+'/api/sync')).json();
  const serialized=JSON.stringify(view.items);
  assert.doesNotMatch(serialized,/never-expose|private-location|file:\/\/|base64|outside\.jpg/);
  assert.equal(view.items.at(-7).text,'检查一下');
  assert.equal(view.items.at(-1).images[0].src,'/api/media/missing');
  const pics=view.items.flatMap(i=>i.images||[]).map(i=>i.src).filter(i=>!i.endsWith('missing'));
  assert.equal(pics.length,6);
  const links=view.items.at(-2).text.match(/\/api\/media\/[\w-]{43}/g);
  assert.equal(links.length,2);
  for(const src of new Set([...pics,links[0]])){
    const r=await fetch(base+src);
    assert.equal(r.status,200);
    assert.equal(r.headers.get('Content-Type'),'image/png');
    assert.equal(r.headers.get('Cache-Control'),'no-store');
    assert.deepEqual(Buffer.from(await r.arrayBuffer()),bytes);
  }
  const jpg=await fetch(base+links[1]);
  assert.equal(jpg.headers.get('Content-Type'),'image/jpeg');
  assert.equal((await jpg.arrayBuffer()).byteLength,fs.statSync('assets/night.jpg').size);
  let sharp;
  try{sharp=require('sharp');}catch{}
  if(sharp){
    for(const src of [links[1],pics[1]]){
      const results=await Promise.all(Array.from({length:3},async()=>{
        const r=await fetch(base+src+'?thumb=1');
        assert.equal(r.headers.get('Content-Type'),'image/webp');
        return Buffer.from(await r.arrayBuffer());
      }));
      assert.deepEqual(results[0],results[1]);
      assert.deepEqual(results[1],results[2]);
      const metadata=await sharp(results[0]).metadata();
      assert.ok(metadata.height<=240&&metadata.width<=512);
      if(src===links[1])assert.ok(results[0].length<fs.statSync('assets/night.jpg').size/10);
    }
    assert.equal(store.media.thumbnails.size,2);
  }
  assert.equal((await fetch(base+'/api/media/missing')).status,404);
  if(app.networks.length){
    const {links:[link],pin}=await (await fetch(base+'/api/pairing')).json();
    const origin=new URL(link.href).origin;
    assert.equal((await fetch(origin+pics[0])).status,401);
    assert.equal((await fetch(origin+pics[0]+'?thumb=1')).status,401);
    const pair=await fetch(origin+'/api/pair',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify({code:pin})});
    const headers={Cookie:pair.headers.get('set-cookie').split(';')[0]};
    const pic=await fetch(origin+pics[0],{headers});
    assert.equal(pic.status,200);await pic.arrayBuffer();
    await fetch(base+'/api/reset',{method:'POST',headers:{origin:base,'Content-Type':'application/json'},body:'{}'});
    assert.equal((await fetch(origin+pics[0],{headers})).status,401);
  }
  store.tasks.delete(view.id);
  assert.equal((await fetch(base+pics[0])).status,404);
});

test('only structured public details and all visible summary paragraphs survive projection',()=>{
  const map=item=>projectItem(item,process.cwd(),3200,new MediaIndex(),'thread',800);
  const summary=map({type:'reasoning',summary:['说明 A','说明 B'],content:['never-expose']});
  assert.equal(summary.text,'说明 A\n\n说明 B');
  assert.equal(summary.took,2400);
  const timing=map({type:'reasoning',content:['never-expose']});
  assert.equal(timing.kind,'thinking');
  assert.equal(timing.took,2400);
  assert.doesNotMatch(JSON.stringify(timing),/never-expose/);
  const cmd=map({type:'commandExecution',command:'never-expose',commandActions:[
    {type:'read',name:'a',path:'src/a.js'},{type:'listFiles',path:'tests'}],exitCode:0});
  assert.deepEqual(cmd.steps,['读取  src/a.js','列出目录  tests']);
  const changes=map({type:'fileChange',changes:[{path:'src/a.js',kind:{type:'update'},diff:'--- a\n+++ b\n+never-expose\n-something\n+added'}]});
  assert.match(changes.files[0],/\+2  −1/);
  const web=map({type:'webSearch',query:'WebKit',results:[{url:'https://example.org/?never-expose'}]});
  assert.deepEqual(web.sources,['WebKit','example.org']);
  assert.doesNotMatch(JSON.stringify({summary,cmd,changes,web}),/never-expose/);
  const legacy=new Task('t','test',process.cwd(),new MediaIndex());
  legacy.accept(JSON.stringify({type:'event_msg',payload:{type:'item_completed',item:{id:'pic',type:'UserMessage',content:[{type:'local_image',path:file}]}}}));
  assert.match(legacy.items[0].images[0].src,/^\/api\/media\/[\w-]{43}$/);
});

test('same-ID edits refresh existing items while append-only updates stay incremental',async t=>{
  const {store,records,entry}=sample();
  const app=await openServer({store,interfaces:[],port:0});
  t.after(()=>app.close());
  const get=async q=>(await fetch('http://127.0.0.1:'+app.port+'/api/sync?'+q)).json();
  const first=await get('');
  const task=store.tasks.get(first.id);
  const query=new URLSearchParams({id:first.id,generation:first.generation,since:first.items.length,anchor:first.items.at(-1).id});
  records.push(entry('agentMessage',{text:'新增记录'}));
  await store.hydrate(task,true);
  const changed=await get(query);
  assert.equal(changed.append,true);
  assert.equal(changed.items.length,1);
  records[2].item.summary.push('补充说明');
  await store.hydrate(task,true);
  const edited=await get(query);
  assert.ok(!edited.append);
  assert.match(edited.items[2].text,/补充说明/);
});

test('public streamed summaries remain after completion, operations are updated in place',async t=>{
  const {store,writerClients}=sample();
  await store.start();t.after(()=>store.close());
  const {id}=await store.send({mode:'new',space:store.projects()[0].id,text:'测试',requestId:'live-process-demo'});
  const client=writerClients[0],task=store.tasks.get(id);
  const emit=(method,p)=>client.emit('notification',method,{threadId:id,...p});
  for(const [index,text] of ['第一段','第二段'].entries())
    emit('item/reasoning/summaryTextDelta',{itemId:'summary',delta:text,summaryIndex:index});
  emit('item/completed',{item:{id:'summary',type:'reasoning',summary:[],content:['never-expose']}});
  assert.equal(task.items.at(-1).text,'第一段\n\n第二段');
  const item={type:'commandExecution',id:'check',command:'npm test'};
  emit('item/started',{item,startedAtMs:500});
  assert.equal(task.items.at(-1).status,'running');
  emit('item/completed',{item:{...item,status:'completed',exitCode:0},completedAtMs:900});
  assert.equal(task.items.filter(i=>i.id==='check').length,1);
  assert.equal(task.items.at(-1).took,400);
  assert.equal(task.items.at(-1).status,'done');
});
