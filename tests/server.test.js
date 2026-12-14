const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {openServer}=require('../server');
const {fixture}=require('./fixture');

test('workspace, projection, new records and incremental reads',async t=>{
  const config=fixture();
  const app=await openServer({...config,interfaces:[],port:0});
  t.after(()=>app.close());
  const base='http://127.0.0.1:'+app.port;
  const get=async q=>(await fetch(base+'/api/sync'+q)).json();
  const initial=await get('');
  assert.equal(initial.list.length,4);
  assert.equal(initial.id,config.current.id);
  assert.doesNotMatch(JSON.stringify(initial),/private-sentinel|not-in-this-workspace|other-project|raw_content/);
  assert.equal(initial.items.find(i=>i.kind==='files').files[0],'新增  public/app.js');
  assert.equal(initial.list[0].state,'running');
  const pending=get('?wait='+initial.revision+'&id='+initial.id);
  config.current.agent('新的进度');
  app.store.refresh();
  const update=await pending;
  assert.equal(update.items.at(-1).text,'新的进度');
  const row=Buffer.from(JSON.stringify({timestamp:new Date().toISOString(),type:'event_msg',payload:{type:'agent_message',message:'汉字'}})+'\n');
  const split=row.indexOf(Buffer.from('汉'))+1;
  fs.appendFileSync(config.current.file,row.subarray(0,split));
  app.store.refresh();
  assert.equal((await get('')).items.length,update.items.length);
  fs.appendFileSync(config.current.file,row.subarray(split));
  app.store.refresh();
  assert.equal((await get('')).items.at(-1).text,'汉字');
  config.current.end();
  const newer=config.task('new');
  newer.user('新会话');
  app.store.refresh(true);
  const next=await get('');
  assert.equal(next.id,newer.id);
  assert.equal(next.list.find(i=>i.id===initial.id).state,'done');
  assert.equal((await get('?id='+initial.id)).items.at(-1).kind,'end');
  for (const file of ['/','/apple-touch-icon.png','/manifest.webmanifest','/app.js','/style.css','/icon-512.png']) {
    const r=await fetch(base+file);assert.equal(r.status,200,file);await r.arrayBuffer();
  }
  assert.equal((await fetch(base+'/tasks.js')).status,404);
  assert.equal((await fetch(base+'/api/pairing',{headers:{Origin:'https://outside.invalid'}})).status,403);
});

test('phone pairing, data visibility, revocation and rate limit',async t=>{
  const app=await openServer({...fixture(),port:0});
  t.after(()=>app.close());
  if(!app.networks.length)return t.skip('No LAN address available');
  const pc='http://127.0.0.1:'+app.port;
  const control=await (await fetch(pc+'/api/pairing')).json();
  const phone=control.links[0].href.slice(0,-1);
  const send=(origin,route,code)=>fetch(origin+'/api/'+route,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({code})});
  assert.equal((await fetch(phone+'/api/sync')).status,401);
  assert.equal((await fetch(phone+'/api/pairing')).status,403);
  const auth=await send(phone,'pair',control.pin);
  assert.equal(auth.status,200);
  const headers={Cookie:auth.headers.get('set-cookie').split(';')[0]};
  const data=await (await fetch(phone+'/api/sync',{headers})).json();
  assert.equal(data.local,false);
  assert.equal(data.list.length,4);
  assert.equal((await send(phone,'reset')).status,404);
  assert.equal((await send(pc,'reset')).status,200);
  assert.equal((await fetch(phone+'/api/sync',{headers})).status,401);
  for(let i=0;i<6;i++) assert.equal((await send(phone,'pair','xxxxxx')).status,401);
  assert.equal((await send(phone,'pair','xxxxxx')).status,429);
});
